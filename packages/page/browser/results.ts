// What the evidence shows about each requirement. The server uses this too, for the overview.
import { proofOf, type Proof } from '@studio/project/proof'
import type { Brief, CriterionResult, Requirement, TaskEvidence, TaskState } from './types.ts'

export interface ShownCriterion extends Pick<Proof, 'outcome' | 'why'> {
  id: string
  text: string
  /** Whether any test has been about it, even if that no longer counts. */
  tried: boolean
  /** Names of the tests that show it. */
  tests: string[]
}

export interface ShownRequirement {
  id: string
  title: string
  /** `open`: not everything about it is shown to work. */
  outcome: 'passed' | 'failed' | 'open'
  criteria: ShownCriterion[]
  /** The results behind that, oldest first. */
  evidence: TaskEvidence[]
  /** Their screenshots and recordings, with the task that made them and the words that were tested. */
  shown: (CriterionResult & { task: string; text: string })[]
}

export function requirementResult({ id, title, criteria }: Requirement, tasks: TaskState[]): ShownRequirement {
  const all = tasks.flatMap(({ evidence }) => evidence ?? [])
  const judged = criteria.map((criterion) => {
    const { outcome, why, evidence } = proofOf(criterion, all)
    // Results for other words say nothing about these, so nothing of them is shown.
    const own = evidence?.words?.[criterion.id] === criterion.text ? evidence : null
    return { id: criterion.id, text: criterion.text, outcome, why, tried: evidence !== null, own, results: own?.criteria.filter((each) => each.id === criterion.id) ?? [] }
  })
  const tested = judged.filter(({ outcome }) => outcome !== 'by-hand')
  return {
    id, title,
    outcome: tested.some(({ outcome }) => outcome === 'failed') ? 'failed'
      : tested.length > 0 && tested.every(({ outcome }) => outcome === 'passed') ? 'passed' : 'open',
    criteria: judged.map(({ id, text, outcome, why, tried, results }) => ({ id, text, outcome, why, tried, tests: results.flatMap(({ tests }) => tests) })),
    evidence: [...new Set(judged.flatMap(({ own }) => own ?? []))].toSorted((a, b) => a.finishedAt.localeCompare(b.finishedAt)),
    shown: judged.flatMap(({ text, own, results }) => results.map((each) => ({ ...each, text, task: own!.task }))),
  }
}

export function provenRequirements(brief: Brief, tasks: TaskState[]): number {
  return brief.requirements.filter((each) => requirementResult(each, tasks).outcome === 'passed').length
}

/** Everything that isn't shown to work although nothing about it failed, with the reason. */
export function notTested(brief: Brief, tasks: TaskState[]): { text: string; why: string }[] {
  return brief.requirements
    .flatMap((each) => requirementResult(each, tasks).criteria)
    .filter(({ outcome }) => outcome === 'by-hand' || outcome === 'not-tested')
    .map(({ text, why }) => ({ text, why: why ?? '' }))
}
