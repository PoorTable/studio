// The one rule for what counts as proven. The engine, the reports and the page all use it.
// The page also uses it in the browser, so this file loads nothing.
import type { Criterion } from './brief.ts'
import type { TaskEvidence } from './evidence.ts'

export const CHECKS = ['scope', 'code', 'modules', 'design', 'unit', 'acceptance', 'accessibility', 'appearance'] as const

export interface Proof {
  /** `by-hand`: only a person can judge it. */
  outcome: 'passed' | 'failed' | 'not-tested' | 'by-hand'
  /** In words for the user. Null when it's proven. */
  why: string | null
  /** The result that this comes from. */
  evidence: TaskEvidence | null
}

/** Whether a criterion works as it's written now. Only its newest result counts, because later work can break or mend it. */
export function proofOf({ id, text, test }: Criterion, all: TaskEvidence[]): Proof {
  const evidence = all
    .filter(({ criteria }) => criteria.some((each) => each.id === id))
    .toSorted((a, b) => a.finishedAt.localeCompare(b.finishedAt)).at(-1) ?? null
  const proof = (outcome: Proof['outcome'], why: string | null): Proof => ({ outcome, why, evidence })
  if (test === 'by-hand') return proof('by-hand', 'Only a person can judge it.')
  if (!evidence) return proof('not-tested', 'Nothing has tested it yet.')

  const { words, checks } = evidence
  const results = evidence.criteria.filter((each) => each.id === id)
  if (!words || !Object.hasOwn(words, id)) return proof('not-tested', "The result doesn't say what was tested.")
  if (words[id] !== text) return proof('not-tested', 'It has changed since it was tested.')
  if (results.some(({ outcome }) => outcome === 'failed')) return proof('failed', 'Its tests failed.')
  const failed = checks.find(({ outcome }) => outcome === 'failed')
  if (failed) return proof('failed', `The ${failed.check} check failed.`)
  if (results.some(({ outcome }) => outcome !== 'passed')) return proof('not-tested', "The tests didn't check it.")
  if (results.some(({ tests }) => tests.length === 0)) return proof('not-tested', 'No test covers it.')
  const open = CHECKS.find((name) => !checks.some(({ check }) => check === name) || checks.some(({ check, outcome }) => check === name && outcome !== 'passed'))
  if (open) return proof('not-tested', `The ${open} check didn't run.`)
  return proof('passed', null)
}
