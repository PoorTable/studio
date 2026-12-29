// The one rule for what counts as proven. The engine, the reports and the page all use it.
// The page also uses it in the browser, so this file loads nothing.
import type { Criterion, Requirement } from './brief.ts'
import type { TaskEvidence } from './evidence.ts'

export const CHECKS = ['scope', 'code', 'modules', 'design', 'unit', 'acceptance', 'accessibility', 'appearance'] as const

/** Every requirement needs a screenshot at each of these. */
export const WIDTHS = [390, 1280] as const

/**
 * `works-already`: its test passes, but passed before anything was built for it, and the user said that it works already.
 * `by-hand`: only a person can judge it, and nothing else is open.
 */
export type Outcome = 'passed' | 'works-already' | 'by-hand' | 'not-tested' | 'failed'
const FROM_GOOD_TO_BAD: Outcome[] = ['passed', 'works-already', 'by-hand', 'not-tested', 'failed']

export interface Proof {
  outcome: Outcome
  /** In words for the user. Null when it's proven. */
  why: string | null
  /** The result that this comes from. */
  evidence: TaskEvidence | null
}

export interface RequirementProof {
  outcome: Outcome
  /** Empty when it's proven. */
  why: string[]
  criteria: (Proof & { id: string; text: string })[]
}

/**
 * Whether a criterion works as it's written now. Only its newest result counts, because later work can
 * break or mend it. Files that can't be read are up to the caller: they may hide a newer result.
 */
export function proofOf(criterion: Criterion, all: TaskEvidence[]): Proof {
  const own = newest(all.filter(({ criteria }) => criteria.some(({ id }) => id === criterion.id)))
  if (criterion.test === 'by-hand') return { outcome: 'by-hand', why: 'Only a person can judge it.', evidence: own[0] ?? null }
  if (own.length === 0) return { outcome: 'not-tested', why: 'Nothing has tested it yet.', evidence: null }
  const proof = worst(own.map((evidence) => judge(criterion, evidence)))
  // The checks look at the whole project, so later work that broke something counts here too.
  const broken = newest(all).find((each) => !own.includes(each) && failedCheck(each))
  return proof.outcome !== 'failed' && broken
    ? { outcome: 'failed', why: `The ${failedCheck(broken)} check failed later, in ${broken.task}.`, evidence: broken }
    : proof
}

/** Whether nobody has seen the test of a criterion fail, so a pass shows less than usual. Only the newest result counts here too. */
export function isNeverFailed(id: string, all: TaskEvidence[]): boolean {
  return newest(all.filter(({ criteria }) => criteria.some((each) => each.id === id))).some(({ neverFailed }) => neverFailed?.includes(id))
}

export function proofOfRequirement(requirement: Requirement, all: TaskEvidence[]): RequirementProof {
  const criteria = requirement.criteria.map((each) => ({ id: each.id, text: each.text, ...proofOf(each, all) }))
  const why = new Set(criteria.flatMap((each) => each.why ?? []))
  let { outcome } = worst(criteria)

  const passed = criteria.filter((each) => each.outcome === 'passed' || each.outcome === 'works-already')
  const open = (reason: string) => {
    why.add(reason)
    if (outcome !== 'failed') outcome = 'not-tested'
  }
  if (passed.some(({ evidence }) => evidence!.words![requirement.id] !== requirement.text)) open('Its description has changed since it was tested.')
  if (passed.length > 0 && outcome !== 'not-tested' && outcome !== 'failed') {
    const shown = passed.flatMap(({ id, evidence }) => evidence!.criteria.filter((each) => each.id === id).flatMap(({ screenshots }) => screenshots))
    for (const width of WIDTHS) if (!shown.some((each) => each.width === width)) open(`There is no screenshot at ${width} px.`)
  }
  return { outcome, why: [...why], criteria }
}

function judge({ id, text }: Criterion, evidence: TaskEvidence): Proof {
  const { words, checks } = evidence
  const proof = (outcome: Outcome, why: string | null): Proof => ({ outcome, why, evidence })
  const results = evidence.criteria.filter((each) => each.id === id)
  if (!words || !Object.hasOwn(words, id)) return proof('not-tested', "The result doesn't say what was tested.")
  if (words[id] !== text) return proof('not-tested', 'It has changed since it was tested.')
  if (results.some(({ outcome }) => outcome === 'failed')) return proof('failed', 'Its tests failed.')
  const failed = failedCheck(evidence)
  if (failed) return proof('failed', `The ${failed} check failed.`)
  if (results.some(({ outcome }) => outcome !== 'passed')) return proof('not-tested', "The tests didn't check it.")
  if (results.some(({ tests }) => !tests.some((name) => name.trim() !== ''))) return proof('not-tested', 'No test covers it.')
  const open = CHECKS.find((name) => !checks.some(({ check }) => check === name) || checks.some(({ check, outcome }) => check === name && outcome !== 'passed'))
  if (open) return proof('not-tested', `The ${open} check didn't run.`)
  if (isNeverFailed(id, [evidence])) return proof('works-already', 'Its test passes, but it was never seen failing. A person said that it works already.')
  return proof('passed', null)
}

/** More than one if they have the same time. */
function newest(all: TaskEvidence[]): TaskEvidence[] {
  const last = Math.max(...all.map(({ finishedAt }) => Date.parse(finishedAt)))
  return all.filter(({ finishedAt }) => Date.parse(finishedAt) === last)
}

/** A check that says it passed and still lists failures counts as failed. */
function failedCheck({ checks }: TaskEvidence): string | undefined {
  return checks.find(({ outcome, failures }) => outcome === 'failed' || (outcome === 'passed' && failures.length > 0))?.check
}

function worst<T extends { outcome: Outcome }>(all: T[]): T {
  return all.reduce((a, b) => (FROM_GOOD_TO_BAD.indexOf(b.outcome) > FROM_GOOD_TO_BAD.indexOf(a.outcome) ? b : a))
}
