import { MODEL_SERVERS, MODELS, nameOf, redact, runJob, type JobResult, type Launch, type ModelId } from '@studio/agents'
import { refusalList, type Refusal } from '@studio/boundary'
import { buildingAdvice } from './building-advice.ts'
import { inFreshCopy, trials, type Trial } from './trials.ts'

export const STEPS = ['questions', 'look', 'planning', 'tests', 'building'] as const
type Step = (typeof STEPS)[number]

export interface FitJob {
  name: Trial['name']
  passed: boolean
  /** Why it failed, for people. Empty when it passed. */
  reason: string
  ms: number
}

export interface FitReport {
  model: ModelId
  jobs: FitJob[]
  suits: Step[]
  /** Which one, for a model on this computer: `qwen3:8b`, or `lmstudio/qwen3-8b`. */
  localModel?: string | null
  warnings: string[]
  refusals: Refusal[]
  /** Null when the agent doesn't report it. */
  costUsd: number | null
}

export const JOB_NAMES: Record<FitJob['name'], string> = { write: 'Write a file', look: 'Design a small look', edit: 'Fix a bug', run: 'Run a program' }

const JOB_LIMIT_MS = 5 * 60_000

/** Gives a model a few small jobs and says which of Studio's steps it suits. Studio looks at the files, not at what the agent says. */
export async function runFit(id: ModelId, launch: Launch, signal?: AbortSignal, onJob?: (job: FitJob) => void, inApp = false): Promise<FitReport> {
  const jobs: FitJob[] = []
  const refused = refusalList()
  let costUsd: number | null = null
  let cannotStart = false

  for (const trial of trials(signal)) {
    let job: FitJob = { name: trial.name, passed: false, reason: "Not tried, because the job before it couldn't start.", ms: 0 }
    if (!cannotStart) {
      const { result, problem } = await inFreshCopy(trial.files, async (copy) => {
        const result = await runJob({ workingCopy: copy, prompt: trial.prompt, timeLimitMs: JOB_LIMIT_MS, allowPackages: false, signal }, launch)
        return { result, problem: result.outcome === 'finished' ? await trial.judge(copy) : explain(id, result, inApp) }
      })
      job = { name: trial.name, passed: problem === '', reason: redact(problem, launch.secrets), ms: result.ms }
      cannotStart = ['needs-sign-in', 'model-not-offered', 'cancelled'].includes(result.outcome)
      if (result.costUsd !== null) costUsd = (costUsd ?? 0) + result.costUsd
      for (const { kind, target, at } of result.refusals) refused.add(kind, target, at)
    }
    jobs.push(job)
    onJob?.(job)
  }

  const did = (wanted: Trial['name']) => jobs.some(({ name, passed }) => name === wanted && passed)
  // Looks and plans are long files with many rules, which is far harder than a short one.
  const suits: Step[] = did('write') ? (did('look') ? ['questions', 'look', 'planning'] : ['questions']) : []
  const warnings: string[] = []
  let canBuild = jobs.every(({ passed }) => passed)
  const server = launch.localModel
  if (server) {
    const advice = buildingAdvice(server.kind, await MODEL_SERVERS[server.kind].contextOf(server))
    canBuild &&= advice.canBuild
    if (advice.warning) warnings.push(advice.warning)
  }
  if (canBuild) suits.push('tests', 'building')
  return { model: id, jobs, suits, localModel: server ? nameOf(server) : null, warnings, refusals: refused.all(), costUsd }
}

export function explain(id: ModelId, { outcome, detail }: JobResult, inApp = false): string {
  if (outcome !== 'needs-sign-in') return detail
  const { label, signIn, suggestedEnv } = MODELS[id]
  if (inApp) return `${label} didn't take the ${signIn ? 'sign-in or the key' : 'key'}. Look at it again under Models. ${detail}`
  const ways = [signIn && `run: studio signin ${id}`, suggestedEnv && `pass a key that works with --pass-env ${suggestedEnv}`].filter(Boolean)
  return `${label} isn't signed in. To fix it, ${ways.join(', or ')}. ${detail}`
}
