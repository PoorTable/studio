// Whether something really works. Nothing else in Studio may call a task or an app done.
import { CHECKS, proofOfRequirement, type Brief, type CheckResult, type CriterionResult, type Requirement, type TaskEvidence } from '@studio/project'

export interface Results { checks: CheckResult[]; criteria: CriterionResult[] }

/** Why these results don't show that these criteria work, in words for whoever built them. */
export function missingProof({ criteria: ids }: { criteria: string[] }, brief: Brief, { checks, criteria }: Results): string[] {
  const failed = checks.filter(({ outcome, failures }) => outcome === 'failed' || (outcome === 'passed' && failures.length > 0))
  if (failed.length > 0) {
    return failed.flatMap(({ check, failures }) => (failures.length > 0
      ? failures.map((failure) => `${check}: ${failure}`)
      : [`${check}: This check failed without saying why.`]))
  }
  const open = CHECKS.filter((name) => !checks.some(({ check, outcome }) => check === name && outcome === 'passed'))
  const shown = (id: string) => {
    const results = criteria.filter((each) => each.id === id)
    return results.length > 0 && results.every(({ outcome, tests }) => outcome === 'passed' && tests.some((name) => name.trim() !== ''))
  }
  const own = brief.requirements.flatMap((each) => each.criteria).filter(({ id, test }) => test === 'browser' && ids.includes(id) && !shown(id))
  const broken = criteria.filter(({ id, outcome }) => outcome === 'failed' && !own.some((each) => each.id === id))
  return [
    ...open.map((name) => `${name}: This check didn't run, so nothing shows that this works.`),
    ...own.map(({ id, text }) => `${id}: No test showed that this works: ${text}`),
    ...broken.map(({ id }) => `${id}: This no longer works.`),
  ]
}

/** What isn't shown to work as it's written now, with the reason. An app is done only when there is nothing. */
export function unproven(requirements: Requirement[], tasks: { evidence: TaskEvidence | null }[]): string[] {
  const all = tasks.flatMap(({ evidence }) => evidence ?? [])
  return requirements.flatMap((requirement) => {
    const { outcome, why, criteria } = proofOfRequirement(requirement, all)
    if (outcome === 'failed' || outcome === 'not-tested') return [`${requirement.id}: ${why.join(' ')}`]
    // A person judges what was built, so something has to be built. The reports ask for this as well.
    return criteria.filter((each) => each.outcome === 'by-hand' && each.evidence?.words?.[each.id] !== each.text)
      .map(({ id }) => `${id}: Nothing was built for it as it's written now.`)
  })
}

/** What goes into `result.json`. A person's judgement stays "not tested", whatever the results say. */
export function provenCriteria({ criteria: ids }: { criteria: string[] }, brief: Brief, results: CriterionResult[]): CriterionResult[] {
  return brief.requirements.flatMap(({ criteria }) => criteria).filter(({ id }) => ids.includes(id)).map(({ id, test }) => {
    const result = results.find((each) => each.id === id)
    return result && test === 'browser' ? result : { id, outcome: 'not-tested', tests: [], screenshots: [], recording: null }
  })
}
