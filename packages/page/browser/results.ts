// What the evidence shows about each requirement, in the form this page needs. The rule itself is Studio's own.
// The server uses this too, for the overview.
import { proofOfRequirement, type Outcome, type Proof } from '@studio/project/proof'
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
  outcome: Outcome
  /** Reasons that are about all of it. Each criterion has its own besides. */
  why: string[]
  criteria: ShownCriterion[]
  /** The results behind that, oldest first. */
  evidence: TaskEvidence[]
  /** Their screenshots and recordings, with the task that made them and the words that were tested. */
  shown: (CriterionResult & { task: string; text: string })[]
}

export function requirementResult(requirement: Requirement, tasks: TaskState[]): ShownRequirement {
  const { outcome, why, criteria } = proofOfRequirement(requirement, tasks.flatMap(({ evidence }) => evidence ?? []))
  const judged = criteria.map(({ evidence, ...criterion }) => {
    // Results for other words say nothing about these, so nothing of them is shown.
    const own = evidence?.words?.[criterion.id] === criterion.text ? evidence : null
    return { ...criterion, tried: evidence !== null, own, results: own?.criteria.filter(({ id }) => id === criterion.id) ?? [] }
  })
  return {
    id: requirement.id, title: requirement.title, outcome,
    why: why.filter((reason) => !criteria.some((each) => each.why === reason)),
    criteria: judged.map(({ own, results, ...criterion }) => ({ ...criterion, tests: results.flatMap(({ tests }) => tests) })),
    evidence: [...new Set(judged.flatMap(({ own }) => own ?? []))].toSorted((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt)),
    shown: judged.flatMap(({ text, own, results }) => results.map((each) => ({ ...each, text, task: own!.task }))),
  }
}

export interface Overall {
  all: number
  passed: number
  /** Requirements that are shown to work as far as a machine can tell. */
  byHand: number
  /** Requirements that failed, or that something still has to test. */
  open: number
  /** Criteria whose tests pass, but were never seen failing, in the words of the brief. */
  neverFailed: string[]
  /** What a person has to judge, in the words of the brief. */
  check: string[]
}

export function overall(brief: Brief, tasks: TaskState[]): Overall {
  const results = brief.requirements.map((each) => requirementResult(each, tasks))
  const having = (wanted: Outcome) => results.filter(({ outcome }) => outcome === wanted).length
  const textsOf = (wanted: Outcome) => results.flatMap(({ criteria }) => criteria).filter(({ outcome }) => outcome === wanted).map(({ text }) => text)
  return { all: results.length, passed: having('passed'), byHand: having('by-hand'), open: having('failed') + having('not-tested'), neverFailed: textsOf('works-already'), check: textsOf('by-hand') }
}

/** Everything that no test has shown, although a test could, with the reason. */
export function notTested(brief: Brief, tasks: TaskState[]): { text: string; why: string }[] {
  return brief.requirements.map((each) => requirementResult(each, tasks)).flatMap(({ title, why, criteria }) => [
    ...criteria.filter(({ outcome }) => outcome === 'not-tested').map(({ text, why }) => ({ text, why: why ?? '' })),
    ...(why.length > 0 ? [{ text: title, why: why.join(' ') }] : []),
  ])
}
