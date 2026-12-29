import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CheckResult, CriterionResult, Requirement, TaskEvidence } from '@studio/project'
import { missingProof, unproven } from '../src/proof.ts'
import { brief, passed, requirement, screenshots, task, wordsFor } from './samples.ts'

const works = (id: string, changes: Partial<CriterionResult> = {}): CriterionResult => ({ id, outcome: 'passed', tests: [`${id}: it works`], screenshots: screenshots(id), recording: null, ...changes })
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
  'a check that passed and lists failures': missing([...without('code'), { check: 'code', outcome: 'passed', failures: ['a.ts:3 wrong type'], ms: 1 }], [works('R1.1')]),
  'a check that has no result': missing(without('appearance'), [works('R1.1')]),
  "a check that didn't run": missing([...without('unit'), { check: 'unit', outcome: 'not-run', failures: [], ms: 0 }], [works('R1.1')]),
  'no results at all': missing([], []),
  'a criterion without a result': missing(passed(), []),
  "a criterion that wasn't tested": missing(passed(), [works('R1.1', { outcome: 'not-tested' })]),
  'a criterion that passed without a test': missing(passed(), [works('R1.1', { tests: [] })]),
  'a criterion whose test has no name': missing(passed(), [works('R1.1', { tests: [' '] })]),
  'a criterion with two results that differ': missing(passed(), [works('R1.1'), works('R1.1', { outcome: 'failed' })]),
  "another task's criterion that broke": missing(passed(), [works('R1.1'), works('R2.1', { outcome: 'failed' })]),
})) {
  test(`${name} proves nothing`, () => assert.notDeepEqual(problems, []))
}

const evidence = (id: string, criteria: CriterionResult[], changes: Partial<TaskEvidence> = {}) => ({ evidence: {
  task: id, title: '', module: '', criteria, checks: passed(), builtBy: { model: 'red', agentModel: null, attempts: 1 }, costUsd: null, hints: [],
  finishedAt: `2026-12-29T10:00:0${id.slice(1)}.000Z`, words: wordsFor(criteria.map((each) => each.id)), ...changes,
} satisfies TaskEvidence })
const open = (requirements: Requirement[], ...tasks: { evidence: TaskEvidence | null }[]) => unproven(requirements, tasks)

test('an app is proven when its results show every requirement', () => {
  const both = [evidence('T1', [works('R1.1')]), evidence('T2', [works('R2.1')])]
  assert.deepEqual(open([requirement(1), requirement(2)], ...both), [])
  assert.deepEqual(open([requirement(1), requirement(2)], both[0]!, { evidence: null }), ['R2: Nothing has tested it yet.'])
  assert.deepEqual(open([requirement(1), requirement(2), requirement(3)], ...both), ['R3: Nothing has tested it yet.'])
})

test('the newest result about a criterion counts, not an older one', () => {
  const again = evidence('T3', [works('R1.1', { outcome: 'not-tested' })])
  assert.deepEqual(open([requirement(1)], again, evidence('T1', [works('R1.1')])), ["R1: The tests didn't check it."])
})

test('a result for other words, or without a picture at each width, proves nothing', () => {
  const old = evidence('T1', [works('R1.1')])
  const [phone] = screenshots('R1.1')
  assert.match(open([requirement(1, [{ id: 'R1.1', text: 'Part 1 works offline', test: 'browser' }])], old)[0]!, /changed since it was tested/)
  assert.match(open([{ ...requirement(1), text: 'I want part 1 offline' }], old)[0]!, /description has changed/)
  assert.match(open([requirement(1)], evidence('T1', [works('R1.1')], { words: undefined }))[0]!, /doesn't say what was tested/)
  assert.match(open([requirement(1)], evidence('T1', [works('R1.1', { screenshots: [phone!] })]))[0]!, /no screenshot at 1280 px/)
})

test('what only a person can judge holds nothing back, but what can be tested next to it still has to be', () => {
  const byHand = { id: 'R1.2', text: 'It feels calm', test: 'by-hand' as const }
  const mixed = requirement(1, [...requirement(1).criteria, byHand])
  const built = works('R1.2', { outcome: 'not-tested', tests: [], screenshots: [] })
  const words = { ...wordsFor(['R1.1']), 'R1.2': byHand.text }
  assert.deepEqual(open([requirement(1, [byHand])], evidence('T1', [built], { words })), [])
  assert.deepEqual(open([mixed], evidence('T1', [works('R1.1'), built], { words })), [])
  assert.deepEqual(open([mixed], evidence('T1', [works('R1.1')])), ["R1.2: Nothing was built for it as it's written now."])
  assert.match(open([mixed])[0]!, /Nothing has tested it yet/)
})
