import {
  client, methods, ndJsonStream, PROTOCOL_VERSION, RequestError,
  type ActiveSession, type ClientContext, type SessionConfigOption, type SessionUpdate,
} from '@agentclientprotocol/sdk'
import { openBoundary, type ConfinedProcess, type Refusal } from '@studio/boundary'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { stripVTControlCharacters } from 'node:util'
import { openGate, type Gate, type ModelServer } from './gate.ts'
import { createAgentHome, redact } from './home.ts'
import { decidePermission } from './permissions.ts'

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

export type Outcome =
  | 'finished' | 'stopped-early' | 'needs-sign-in' | 'model-not-offered'
  | 'agent-error' | 'crashed' | 'timed-out' | 'cancelled'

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
const CANCEL_GRACE_MS = 5_000

/** Thrown inside a job to end it with an outcome. */
class Ending extends Error {
  readonly outcome: Outcome
  constructor(outcome: Outcome, detail: string) {
    super(detail)
    this.outcome = outcome
  }
}

/**
 * Gives a confined agent one job in a fresh session. Never throws for anything an agent does.
 * Throws a `SetupError` when the agent's folder can't be used.
 */
export async function runJob(job: Job, launch: Launch): Promise<JobResult> {
  const startedAt = performance.now()
  const heard = { text: '', costUsd: null as number | null }
  const refusedRequests = new Map<string, Refusal>()
  const refuse = (kind: Refusal['kind'], target: string) => {
    if (!refusedRequests.has(`${kind} ${target}`)) refusedRequests.set(`${kind} ${target}`, { kind, target, at: new Date().toISOString() })
  }
  const hide = (text: string) => redact(text, launch.secrets)
  // Longer than the limit, so a key that the limit cuts in half is still whole when it's hidden.
  const heardLimit = TEXT_LIMIT + Math.max(0, ...launch.secrets.map((secret) => secret.length))
  const finish = (outcome: Outcome, detail: string, refusals: Refusal[] = []): JobResult => ({
    outcome,
    text: hide(heard.text).slice(-TEXT_LIMIT),
    detail: hide(plainText(detail)).slice(-DETAIL_LIMIT),
    refusals: [...refusals, ...refusedRequests.values()].map((refusal) => ({ ...refusal, target: hide(refusal.target) })),
    costUsd: heard.costUsd,
    ms: Math.round(performance.now() - startedAt),
  })
  if (job.signal?.aborted) return finish('cancelled', 'The job was cancelled.')

  await createAgentHome(launch.agentHome)
  const workingCopy = await realpath(job.workingCopy)
  const agentHome = await realpath(launch.agentHome)
  const tempDir = await realpath(await mkdtemp(join(tmpdir(), 'studio-job-')))
  const limits = stopAfter(job)
  const { localModel } = launch
  let gate: Gate | undefined
  try {
    gate = localModel && await openGate(localModel, (what) => refuse('network', what))
    const boundary = await openBoundary({
      workingCopy, agentHome, tempDir,
      readable: launch.readable,
      hosts: job.allowPackages ? [...launch.hosts, 'registry.npmjs.org:443'] : launch.hosts,
      localPorts: gate ? [gate.port] : [],
      ownServers: launch.ownServers,
    })
    let ending: Ending
    try {
      const child = await boundary.start(launch.command, { ...launch.env, ...(gate && localModel?.env(gate.url)) })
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
        onRefused: (target) => refuse('permission', target),
      })
    } finally {
      await boundary.close()
    }
    return finish(ending.outcome, ending.message, boundary.refusals())
  } finally {
    limits.clear()
    await gate?.close()
    await rm(tempDir, { recursive: true, force: true })
  }
}

interface Conversation {
  prompt: string
  workingCopy: string
  agentModel: string | undefined
  roots: string[]
  onUpdate(update: SessionUpdate): void
  onRefused(target: string): void
}

/** Holds one conversation with a running agent and says how it ended. */
async function talk(child: ConfinedProcess, limitReached: Promise<never>, conversation: Conversation): Promise<Ending> {
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { errors = (errors + chunk).slice(-64_000) })
  child.stdin.on('error', () => {}) // The agent is gone, which `crashed` reports.
  const crashed = child.exited.then(({ code, signal }): never => {
    const how = code === null ? `was ended by ${signal}` : `stopped with code ${code}`
    throw new Ending('crashed', `The agent ${how}.\n${errors.trimEnd().split('\n').slice(-20).join('\n')}`)
  })
  crashed.catch(() => {})
  const orStop = <T>(work: Promise<T>) => Promise.race([work, crashed, limitReached])

  const connection = client({ name: 'studio' })
    .onRequest(methods.client.session.requestPermission, ({ params }) => {
      const { response, refused } = decidePermission(params, conversation.roots)
      if (refused !== null) conversation.onRefused(refused)
      return response
    })
    .connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>))

  let session: ActiveSession | undefined
  let answer: Promise<{ stopReason?: string } | null> | undefined
  try {
    const { protocolVersion } = await orStop(connection.agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: 'studio', version: '0.0.0' },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    }))
    if (protocolVersion !== PROTOCOL_VERSION) {
      return new Ending('agent-error', `The agent speaks protocol version ${protocolVersion}. Studio needs version ${PROTOCOL_VERSION}.`)
    }
    session = await orStop(connection.agent.buildSession(conversation.workingCopy).start())
    if (conversation.agentModel) await orStop(chooseModel(connection.agent, session, conversation.agentModel))
    // Not `session.prompt`, which throws where nobody can catch it when the answer is null.
    answer = connection.agent.request(methods.agent.session.prompt, {
      sessionId: session.sessionId, prompt: [{ type: 'text', text: conversation.prompt }],
    })
    answer.catch(() => {})
    const stopped = answer.then((reply) => ({ kind: 'answer' as const, reason: reply?.stopReason }))
    stopped.catch(() => {})
    for (;;) {
      // Updates first, so none is lost when the answer is already there.
      const message = await orStop(Promise.race([session.nextUpdate(), stopped]))
      if (message.kind === 'session_update') conversation.onUpdate(message.update)
      if (message.kind !== 'answer') continue
      if (message.reason === 'end_turn') return new Ending('finished', '')
      if (typeof message.reason !== 'string') return new Ending('agent-error', 'The agent stopped without saying why.')
      return new Ending('stopped-early', `The agent stopped early: ${message.reason}.`)
    }
  } catch (error) {
    if (error instanceof Ending) {
      if (session && answer && (error.outcome === 'timed-out' || error.outcome === 'cancelled')) {
        await cancel(connection.agent, session.sessionId, answer, crashed)
      }
      return error
    }
    if (error instanceof RequestError) return endingFor(error)
    // The connection broke. If the agent crashed, its exit code says more.
    const crash = await Promise.race([crashed.catch((ending: Ending) => ending), wait(2000)])
    return crash ?? new Ending('crashed', 'The agent closed its connection without an answer.')
  } finally {
    connection.close()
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
  return {
    reached: promise,
    clear() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    },
  }
}

/** Asks the agent to stop by itself, and gives it a moment to. */
async function cancel(agent: ClientContext, sessionId: string, answer: Promise<unknown>, crashed: Promise<never>): Promise<void> {
  const stopped = async () => {
    await agent.notify(methods.agent.session.cancel, { sessionId })
    await answer
  }
  await Promise.race([stopped(), crashed, wait(CANCEL_GRACE_MS)]).catch(() => {})
}

async function chooseModel(agent: ClientContext, session: ActiveSession, model: string): Promise<void> {
  const setting = session.newSessionResponse.configOptions?.find(isModelSetting)
  if (!setting) throw new Ending('model-not-offered', "The agent doesn't let Studio choose a model.")
  const offered = setting.options.flatMap((entry) => ('options' in entry ? entry.options : [entry])).map(({ value }) => value)
  if (!offered.includes(model)) {
    const some = offered.slice(0, 20).join(', ') + (offered.length > 20 ? ` and ${offered.length - 20} more` : '')
    throw new Ending('model-not-offered', `The agent doesn't offer ${model}. It offers: ${some || 'nothing'}.`)
  }
  await agent.request(methods.agent.session.setConfigOption, { sessionId: session.sessionId, configId: setting.id, value: model })
}

function isModelSetting(option: SessionConfigOption): option is SessionConfigOption & { type: 'select' } {
  return option.type === 'select' && option.category === 'model'
}

const NEEDS_SIGN_IN = -32000

function endingFor({ code, message, data }: RequestError): Ending {
  if (code === NEEDS_SIGN_IN) return new Ending('needs-sign-in', `The agent needs you to sign in first. It said: ${message}`)
  const more = data === undefined || data === null ? '' : `\n${typeof data === 'string' ? data : JSON.stringify(data)}`
  return new Ending('agent-error', message + more)
}

/** Agents write this text, so drop anything that could move the cursor or recolor a terminal. */
export function plainText(text: string): string {
  return stripVTControlCharacters(text).replace(/[^\P{Cc}\n\t]/gu, '')
}
