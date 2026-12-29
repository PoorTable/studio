// What the evidence shows about each requirement. The server uses this too, for the overview.
import type { Brief, CriterionResult, Requirement, TaskEvidence, TaskState } from './types.ts'

export interface ShownCriterion {
  id: string
  text: string
  /** `by-hand`: only a person can judge it. `open`: nothing has tested it yet. */
  outcome: CriterionResult['outcome'] | 'by-hand' | 'open'
  tests: string[]
}

export interface ShownRequirement {
  id: string
  title: string
  outcome: 'passed' | 'failed' | 'open'
  criteria: ShownCriterion[]
  /** The tasks that covered it, newest last. */
  evidence: TaskEvidence[]
}

/** The newest result counts, because a later task can cover the same criterion again. */
export function requirementResult(requirement: Requirement, tasks: TaskState[]): ShownRequirement {
  const ids = new Set(requirement.criteria.map(({ id }) => id))
  const evidence = tasks
    .flatMap(({ evidence }) => evidence ?? [])
    .filter(({ criteria }) => criteria.some(({ id }) => ids.has(id)))
    .toSorted((a, b) => a.finishedAt.localeCompare(b.finishedAt))
  const criteria = requirement.criteria.map(({ id, text, test }): ShownCriterion => {
    const result = evidence.flatMap((each) => each.criteria).findLast((each) => each.id === id)
    return { id, text, outcome: test === 'by-hand' ? 'by-hand' : (result?.outcome ?? 'open'), tests: result?.tests ?? [] }
  })
  const tested = criteria.filter(({ outcome }) => outcome !== 'by-hand')
  const outcome = tested.some((each) => each.outcome === 'failed') ? 'failed'
    : tested.length > 0 && tested.every((each) => each.outcome === 'passed') ? 'passed' : 'open'
  return { id: requirement.id, title: requirement.title, outcome, criteria, evidence }
}

export function provenRequirements(brief: Brief, tasks: TaskState[]): number {
  return brief.requirements.filter((each) => requirementResult(each, tasks).outcome === 'passed').length
}

/** Everything that no test has shown, once the work is done. */
export function notTested(brief: Brief, tasks: TaskState[]): string[] {
  return brief.requirements
    .flatMap((each) => requirementResult(each, tasks).criteria)
    .filter(({ outcome }) => outcome === 'by-hand' || outcome === 'not-tested' || outcome === 'open')
    .map(({ text }) => text)
}
