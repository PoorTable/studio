import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CheckResult, CriterionResult, TaskEvidence } from '@studio/project'
import { missingProof, unproven } from '../src/proof.ts'
import { brief, passed, requirement, task, wordsOf } from './samples.ts'

const works = (id: string, changes: Partial<CriterionResult> = {}): CriterionResult => ({ id, outcome: 'passed', tests: [`${id}: it works`], screenshots: [], recording: null, ...changes })
const missing = (checks: CheckResult[], criteria: CriterionResult[]) => missingProof(task(1), brief(), { checks, criteria })
const without = (name: CheckResult['check']) => passed().filter(({ check }) => check !== name)

test('every check passed and every criterion was shown', () => {
  assert.deepEqual(missing(passed(), [works('R1.1')]), [])
})

test('repeats failures word for word, with the check they come from', () => {
  const checks: CheckResult[] = [...passed(['scope']), { check: 'code', outcome: 'failed', failures: ['a.ts:3 wrong type', 'b.ts:1 unused'], ms: 1 }, { check: 'acceptance', outcome: 'not-run', failures: [], ms: 0 }]
  assert.deepEqual(missing(checks, []), ['code: a.ts:3 wrong type', 'code: b.ts:1 unused'])
})

for (const [name, problems] of Object.entries({
  'a check that failed without a reason': missing([...without('code'), { check: 'code', outcome: 'failed', failures: [], ms: 1 }], [works('R1.1')]),
  'a check that passed once and failed once': missing([...passed(), { check: 'code', outcome: 'failed', failures: ['x'], ms: 1 }], [works('R1.1')]),
  'a check that has no result': missing(without('appearance'), [works('R1.1')]),
  "a check that didn't run": missing([...without('unit'), { check: 'unit', outcome: 'not-run', failures: [], ms: 0 }], [works('R1.1')]),
  'no results at all': missing([], []),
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
  words: wordsOf(criteria.map((each) => each.id)),
})

test('an app is proven when a finished task showed every criterion', () => {
  const both = [{ evidence: evidence('T1', [works('R1.1')]) }, { evidence: evidence('T2', [works('R2.1')]) }]
  assert.deepEqual(unproven(brief(), both), [])
  assert.deepEqual(unproven(brief(), [both[0]!, { evidence: null }]), ['R2.1'])
  assert.deepEqual(unproven(brief([requirement(1), requirement(2), requirement(3)]), both), ['R3.1'])
})

test('the latest task about a criterion counts, not an older one', () => {
  const again = { evidence: evidence('T3', [works('R1.1', { outcome: 'not-tested' })]) }
  assert.deepEqual(unproven(brief([requirement(1)]), [{ evidence: evidence('T1', [works('R1.1')]) }, again]), ['R1.1'])
})

test('what only a person can judge needs a finished task, not a test', () => {
  const byHand = brief([requirement(1, [{ id: 'R1.1', text: 'It feels calm', test: 'by-hand' }])])
  assert.deepEqual(unproven(byHand, [{ evidence: { ...evidence('T1', [works('R1.1', { outcome: 'not-tested', tests: [] })]), words: { 'R1.1': 'It feels calm' } } }]), [])
  assert.deepEqual(unproven(byHand, [{ evidence: null }]), ['R1.1'])
})

test('a result for other words proves nothing, also when only a person can judge them', () => {
  const old = [{ evidence: evidence('T1', [works('R1.1')]) }]
  for (const test of ['browser', 'by-hand'] as const) {
    assert.deepEqual(unproven(brief([requirement(1, [{ id: 'R1.1', text: 'Part 1 works offline', test }])]), old), ['R1.1'])
  }
  assert.deepEqual(unproven(brief([requirement(1)]), [{ evidence: { ...old[0]!.evidence, words: undefined } }]), ['R1.1'])
})

test('whatever is accepted for a part also counts for the app, so no app ends up built and never done', () => {
  const outcomes = ['passed', 'failed', 'not-run'] as const
  for (const spoiled of passed()) {
    for (const outcome of outcomes) {
      for (const tests of [[], ['R1.1: it works']]) {
        const checks = passed().map((each) => (each.check === spoiled.check ? { ...each, outcome } : each))
        const criteria = [works('R1.1', { tests })]
        const isAccepted = missing(checks, criteria).length === 0
        const isProven = unproven(brief([requirement(1)]), [{ evidence: { ...evidence('T1', criteria), checks } }]).length === 0
        assert.equal(isAccepted, isProven, `${spoiled.check} ${outcome} ${tests.length}`)
      }
    }
  }
})
