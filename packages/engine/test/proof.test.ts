import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CheckResult, CriterionResult, TaskEvidence } from '@studio/project'
import { missingProof, unproven } from '../src/proof.ts'
import { brief, CHECK_NAMES, passed, requirement, task } from './samples.ts'

const works = (id: string, changes: Partial<CriterionResult> = {}): CriterionResult => ({ id, outcome: 'passed', tests: [`${id}: it works`], screenshots: [], recording: null, ...changes })
const missing = (checks: CheckResult[], criteria: CriterionResult[], names: readonly CheckResult['check'][] = CHECK_NAMES) =>
  missingProof(task(1), brief(), names, { checks, criteria })

test('every check passed and every criterion was shown', () => {
  assert.deepEqual(missing(passed(), [works('R1.1')]), [])
})

test('repeats failures word for word, with the check they come from', () => {
  const checks: CheckResult[] = [...passed(['scope']), { check: 'code', outcome: 'failed', failures: ['a.ts:3 wrong type', 'b.ts:1 unused'], ms: 1 }, { check: 'acceptance', outcome: 'not-run', failures: [], ms: 0 }]
  assert.deepEqual(missing(checks, []), ['code: a.ts:3 wrong type', 'code: b.ts:1 unused'])
})

for (const [name, problems] of Object.entries({
  'a check that failed without a reason': missing([...passed(['scope', 'acceptance']), { check: 'code', outcome: 'failed', failures: [], ms: 1 }], [works('R1.1')]),
  'a check that passed once and failed once': missing([...passed(), { check: 'code', outcome: 'failed', failures: ['x'], ms: 1 }], [works('R1.1')]),
  'a check that has no result': missing(passed(['scope', 'code']), [works('R1.1')]),
  "a check that didn't run": missing([...passed(['scope', 'code']), { check: 'acceptance', outcome: 'not-run', failures: [], ms: 0 }], [works('R1.1')]),
  'no results at all': missing([], []),
  'a blueprint without checks': missing([], [works('R1.1')], []),
  'a criterion without a result': missing(passed(), []),
  "a criterion that wasn't tested": missing(passed(), [works('R1.1', { outcome: 'not-tested' })]),
  'a criterion that passed without a test': missing(passed(), [works('R1.1', { tests: [] })]),
  'a criterion with two results that differ': missing(passed(), [works('R1.1'), works('R1.1', { outcome: 'failed' })]),
  "another task's criterion that broke": missing(passed(), [works('R1.1'), works('R2.1', { outcome: 'failed' })]),
})) {
  test(`${name} proves nothing`, () => assert.notDeepEqual(problems, []))
}

const evidence = (id: string, criteria: CriterionResult[]): TaskEvidence => ({
  task: id, title: '', module: '', criteria, checks: passed(), builtBy: { model: 'red', agentModel: null, attempts: 1 }, costUsd: null, hints: [], finishedAt: '',
})

test('an app is proven when a finished task showed every criterion', () => {
  const both = [{ task: task(1), evidence: evidence('T1', [works('R1.1')]) }, { task: task(2), evidence: evidence('T2', [works('R2.1')]) }]
  assert.deepEqual(unproven(brief(), both), [])
  assert.deepEqual(unproven(brief(), [both[0]!, { task: task(2), evidence: null }]), ['R2.1'])
  assert.deepEqual(unproven(brief([requirement(1), requirement(2), requirement(3)]), both), ['R3.1'])
})

test('the latest task about a criterion counts, not an older one', () => {
  const again = { task: task(3, { criteria: ['R1.1'] }), evidence: evidence('T3', [works('R1.1', { outcome: 'not-tested' })]) }
  assert.deepEqual(unproven(brief([requirement(1)]), [{ task: task(1), evidence: evidence('T1', [works('R1.1')]) }, again]), ['R1.1'])
})

test('what only a person can judge needs a finished task, not a test', () => {
  const byHand = brief([requirement(1, [{ id: 'R1.1', text: 'It feels calm', test: 'by-hand' }])])
  assert.deepEqual(unproven(byHand, [{ task: task(1), evidence: evidence('T1', []) }]), [])
  assert.deepEqual(unproven(byHand, [{ task: task(1), evidence: null }]), ['R1.1'])
})
