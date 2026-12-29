// Whether something really works. Nothing else in Studio may call a task or an app done.
import type { Brief, CheckName, CheckResult, CriterionResult, Task, TaskEvidence } from '@studio/project'

export interface Results { checks: CheckResult[]; criteria: CriterionResult[] }

/** Why these results don't show that the task works. Only an empty list counts as done. */
export function missingProof(task: Task, brief: Brief, names: readonly CheckName[], { checks, criteria }: Results): string[] {
  const failed = checks.filter(({ outcome }) => outcome === 'failed')
  if (failed.length > 0) {
    return failed.flatMap(({ check, failures }) => (failures.length > 0
      ? failures.map((failure) => `${check}: ${failure}`)
      : [`${check}: This check failed without saying why.`]))
  }
  if (names.length === 0) return ['There are no checks, so nothing shows that this works.']
  const open = names.filter((name) => !checks.some(({ check, outcome }) => check === name && outcome === 'passed'))
  const shown = (id: string) => {
    const results = criteria.filter((each) => each.id === id)
    return results.length > 0 && results.every(({ outcome, tests }) => outcome === 'passed' && tests.length > 0)
  }
  const own = brief.requirements.flatMap((each) => each.criteria).filter(({ id, test }) => test === 'browser' && task.criteria.includes(id) && !shown(id))
  const broken = criteria.filter(({ id, outcome }) => outcome === 'failed' && !own.some((each) => each.id === id))
  return [
    ...open.map((name) => `${name}: This check didn't run, so nothing shows that this works.`),
    ...own.map(({ id, text }) => `${id}: No test showed that this works: ${text}`),
    ...broken.map(({ id }) => `${id}: This no longer works.`),
  ]
}

/** The criteria that no finished task has shown to work. An app is done only when there are none. */
export function unproven(brief: Brief, tasks: { task: Task; evidence: TaskEvidence | null }[]): string[] {
  return brief.requirements.flatMap(({ criteria }) => criteria).filter(({ id, test }) => {
    const evidence = tasks.findLast(({ task }) => task.criteria.includes(id))?.evidence
    if (!evidence) return true
    return test === 'browser' && !evidence.criteria.some((result) => result.id === id && result.outcome === 'passed' && result.tests.length > 0)
  }).map(({ id }) => id)
}

/** What goes into `result.json`. A person's judgement stays "not tested", whatever the results say. */
export function provenCriteria(task: Task, brief: Brief, results: CriterionResult[]): CriterionResult[] {
  return brief.requirements.flatMap(({ criteria }) => criteria).filter(({ id }) => task.criteria.includes(id)).map(({ id, test }) => {
    const result = results.find((each) => each.id === id)
    return result && test === 'browser' ? result : { id, outcome: 'not-tested', tests: [], screenshots: [], recording: null }
  })
}
