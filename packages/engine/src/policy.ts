import type { ModelChoice } from '@studio/project'
import type { HintUse, Outcome } from './events.ts'

/** One finished job, as far as it matters for what comes next. */
export interface Try {
  model: ModelChoice
  outcome: Outcome
  /** What was wrong. Goes into the next packet word for word. */
  problems: string[]
  /** What it left to go on from: the text of a file, or a commit. */
  draft: string | null
  hints: HintUse[]
}

export type Decision =
  | { do: 'try'; model: ModelChoice; attempt: number }
  | { do: 'pause'; for: 'sign-in' | 'problem'; detail: string }
  /** Every model has used its attempts. Whoever asked decides what that means. */
  | { do: 'give-up'; tried: { model: string; times: number }[]; problems: string[]; unavailable: string[] }

/**
 * The only place that decides whether to try again, take the next model, pause or give up.
 * `tries` holds what happened since the last fresh start, for this one piece of work.
 */
export function decide(tries: Try[], models: ModelChoice[], attempts: number, mayUse: (model: ModelChoice) => boolean): Decision {
  const allowed = models.filter(mayUse)
  if (allowed.length === 0) return { do: 'pause', for: 'problem', detail: models.length === 0 ? NO_MODEL : NO_LOCAL_MODEL }
  const unavailable: string[] = []
  for (const model of allowed) {
    const own = tries.filter((each) => isSameModel(each.model, model))
    const reason = (outcome: Outcome) => own.findLast((each) => each.outcome === outcome)?.problems.join(' ')
    const signIn = reason('no-sign-in')
    if (signIn !== undefined) return { do: 'pause', for: 'sign-in', detail: `${nameOf(model)}: ${signIn}` }
    const down = reason('unavailable')
    if (down !== undefined) {
      unavailable.push(`${nameOf(model)}: ${down}`)
      continue
    }
    const failed = own.filter(({ outcome }) => outcome === 'failed').length
    if (failed < attempts) return { do: 'try', model, attempt: failed + 1 }
  }
  const failed = tries.filter(({ outcome }) => outcome === 'failed')
  if (failed.length === 0) return { do: 'pause', for: 'problem', detail: unavailable.join('\n') }
  const names = [...new Set(failed.map(({ model }) => nameOf(model)))]
  return {
    do: 'give-up',
    tried: names.map((name) => ({ model: name, times: failed.filter(({ model }) => nameOf(model) === name).length })),
    problems: failed.at(-1)!.problems,
    unavailable,
  }
}

const NO_MODEL = "No model is chosen for this step. Choose one in the app's settings, then continue."
const NO_LOCAL_MODEL = "This app is set to “local only”, and only cloud models are chosen for this step. Choose a local model in the app's settings, then continue."

export function isSameModel(a: ModelChoice, b: ModelChoice): boolean {
  return a.model === b.model && a.localModel === b.localModel
}

/** What to call a model. The engine knows none of them. */
export function nameOf({ model, localModel }: ModelChoice): string {
  return localModel ?? model
}
