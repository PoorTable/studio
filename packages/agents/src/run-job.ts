import { openBoundary, refusalList, type Refusal } from '@studio/boundary'
import { mkdtempDisposable, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ending, talk, type Outcome } from './conversation.ts'
import { openGate, type Gate } from './gate.ts'
import { createAgentHome } from './home.ts'
import { assertRunsHere, type ModelServer } from './model-servers.ts'
import { plainText, redact } from './text.ts'

/** How to start one agent, and what it needs. */
export interface Launch {
  command: string[]
  env: Record<string, string>
  /** Values that must never appear in a result, such as keys. */
  secrets: string[]
  /** Read-only paths, such as the agent's own program. */
  readable: string[]
  hosts: string[]
  /** For a model that runs on this computer. The job reaches its server only through a gate. */
  localModel?: LocalModel
  /** For an agent that needs a server of its own to work. See `Policy`. */
  ownServers?: boolean
  /** The agent's own variable for its temporary folder, if it doesn't go by TMPDIR. */
  tempVariable?: string
  agentHome: string
  /** As the agent names it: `deepseek/deepseek-v4-pro`. Leave out for the agent's default. */
  agentModel?: string
}

export interface LocalModel extends ModelServer {
  /** The variables that send the agent to the gate instead of the server. */
  env(gateUrl: string): Record<string, string>
}

export interface Job {
  workingCopy: string
  prompt: string
  timeLimitMs: number
  /** Lets the job download packages from the npm registry. */
  allowPackages: boolean
  signal?: AbortSignal
}

export interface JobResult {
  /** `finished` means the agent says so. Whether the work is right is for Studio's own checks. */
  outcome: Outcome
  /** The end of what the agent said. Untrusted. */
  text: string
  /** Why it didn't finish, for people. */
  detail: string
  refusals: Refusal[]
  costUsd: number | null
  ms: number
}

const TEXT_LIMIT = 200_000
const DETAIL_LIMIT = 4_000

/**
 * Gives a confined agent one job in a fresh session. Never throws for anything an agent does.
 * Throws a `SetupError` when the agent's folder can't be used, or when a local model isn't really local.
 */
export async function runJob(job: Job, launch: Launch): Promise<JobResult> {
  const startedAt = performance.now()
  const heard = { text: '', costUsd: null as number | null }
  const refused = refusalList()
  const hide = (text: string) => redact(text, launch.secrets)
  // Longer than the limit, so a key that the limit cuts in half is still whole when it's hidden.
  const heardLimit = TEXT_LIMIT + Math.max(0, ...launch.secrets.map((secret) => secret.length))
  const finish = (outcome: Outcome, detail: string, refusals: Refusal[] = []): JobResult => ({
    outcome,
    text: hide(heard.text).slice(-TEXT_LIMIT),
    detail: hide(plainText(detail)).slice(-DETAIL_LIMIT),
    refusals: [...refusals, ...refused.all()].map((refusal) => ({ ...refusal, target: hide(refusal.target) })),
    costUsd: heard.costUsd,
    ms: Math.round(performance.now() - startedAt),
  })
  if (job.signal?.aborted) return finish('cancelled', 'The job was cancelled.')

  const { localModel } = launch
  if (localModel) await assertRunsHere(localModel)
  await createAgentHome(launch.agentHome)
  const workingCopy = await realpath(job.workingCopy)
  const agentHome = await realpath(launch.agentHome)
  await using temp = await mkdtempDisposable(join(await realpath(tmpdir()), 'studio-job-'))
  const tempDir = temp.path
  const limits = stopAfter(job)
  let gate: Gate | undefined
  try {
    gate = localModel && await openGate(localModel, (what) => refused.add('network', what))
    const boundary = await openBoundary({
      workingCopy, agentHome, tempDir,
      readable: launch.readable,
      hosts: job.allowPackages ? [...launch.hosts, 'registry.npmjs.org:443'] : launch.hosts,
      localPorts: gate ? [gate.port] : [],
      ownServers: launch.ownServers,
    })
    let ending: Ending
    try {
      const child = await boundary.start(launch.command, {
        ...launch.env,
        ...(launch.tempVariable && { [launch.tempVariable]: tempDir }),
        ...(gate && localModel?.env(gate.url)),
      })
      ending = await talk(child, limits.reached, {
        prompt: job.prompt,
        workingCopy,
        agentModel: launch.agentModel,
        roots: [workingCopy, tempDir, agentHome],
        onUpdate: (update) => {
          if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
            heard.text = (heard.text + update.content.text).slice(-heardLimit)
          }
          if (update.sessionUpdate === 'usage_update' && update.cost?.currency === 'USD') heard.costUsd = update.cost.amount
        },
        onRefused: (target) => refused.add('permission', target),
      })
    } finally {
      await boundary.close()
    }
    return finish(ending.outcome, ending.message, boundary.refusals())
  } finally {
    limits.clear()
    await gate?.close()
  }
}

/** Turns the time limit and the user's cancel into a promise that ends the job. */
function stopAfter({ timeLimitMs, signal }: Job): { reached: Promise<never>; clear(): void } {
  const { promise, reject } = Promise.withResolvers<never>()
  promise.catch(() => {})
  const timer = setTimeout(() => {
    reject(new Ending('timed-out', `The agent didn't finish within ${Math.round(timeLimitMs / 1000)} seconds.`))
  }, timeLimitMs)
  const onAbort = () => reject(new Ending('cancelled', 'The job was cancelled.'))
  signal?.addEventListener('abort', onAbort, { once: true })
  if (signal?.aborted) onAbort() // While the job was being set up, so the listener came too late.
  return {
    reached: promise,
    clear() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    },
  }
}
