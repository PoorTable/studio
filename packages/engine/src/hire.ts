import type { JobResult } from '@studio/agents'
import type { App } from './app.ts'
import type { HintUse, Outcome } from './events.ts'
import type { JobStep } from './next.ts'
import { clean } from './packets.ts'

const MINUTE = 60_000
const WRITING_MINUTES = 20
const BUILDING_MINUTES = 60

/** How a job ended, before anyone has looked at what it left. */
export interface Ended { outcome: Outcome; problems: string[]; costUsd: number | null; ms: number }

/** The only place that starts an agent. What the agent says is never read, only how it ended. */
export async function hire(app: App, { job, task, model, attempt }: JobStep, workingCopy: string, prompt: string): Promise<Ended> {
  const { options, record, signal } = app
  const allowPackages = job === 'build' && record.tasks.some((each) => each.task.id === task && each.task.packages.length > 0)
  const limit = (job === 'build' ? BUILDING_MINUTES : WRITING_MINUTES) * MINUTE
  const left = record.settings.limits.minutes === null ? Infinity : record.settings.limits.minutes * MINUTE - (record.ms - record.since.ms)
  const startedAt = performance.now()
  const ended = (outcome: Outcome, problems: string[] = [], costUsd: number | null = null): Ended =>
    ({ outcome, problems, costUsd, ms: Math.round(performance.now() - startedAt) })

  // Looked at here and not only when the step was picked, because the user may have changed it since.
  if (signal.aborted) return ended('uncounted')
  if (record.settings.localOnly && options.isCloud(model)) return ended('uncounted')
  app.append({ is: 'started', job, task, model, attempt })
  let result: JobResult
  try {
    result = await options.agent(model, { workingCopy, prompt, timeLimitMs: Math.max(1, Math.min(limit, left)), allowPackages, signal })
  } catch (error) {
    return ended(signal.aborted ? 'uncounted' : 'unavailable', [clean((error as Error).message)])
  }
  const outcome = result.outcome === 'timed-out' && left < limit ? 'uncounted' : OUTCOMES[result.outcome]
  // An agent that stops without being asked to has failed, or it would be started again for ever.
  return ended(result.outcome === 'cancelled' && !signal.aborted ? 'failed' : outcome, outcome === 'ok' ? [] : [reason(result)], result.costUsd)
}

const OUTCOMES: Record<JobResult['outcome'], Outcome> = {
  finished: 'ok',
  'stopped-early': 'failed', crashed: 'failed', 'timed-out': 'failed',
  'needs-sign-in': 'no-sign-in',
  'agent-error': 'unavailable', 'model-not-offered': 'unavailable',
  cancelled: 'uncounted',
}

function reason({ outcome, detail }: JobResult): string {
  return clean(detail).trim().slice(0, 1500) || `The agent ended without a reason (${outcome}).`
}

/** The line in the journal for a finished job. */
export function tried({ job, task, model }: JobStep, ended: Ended, more: { draft?: string | null; hints?: HintUse[] } = {}) {
  return { is: 'tried' as const, job, task, model, ...ended, draft: more.draft ?? null, hints: (more.hints ?? []).map(({ id, title, mayLeave }) => ({ id, title, mayLeave })) }
}
