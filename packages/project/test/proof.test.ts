import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHECKS, proofOf, type TaskEvidence } from '../src/index.ts'

const criterion = { id: 'R1.1', text: 'The page shows the hours', test: 'browser' as const }

function evidence(change: Partial<TaskEvidence> = {}, result: Partial<TaskEvidence['criteria'][number]> = {}): TaskEvidence {
  return {
    task: 'T1', title: 'Hours', module: 'hours', costUsd: null, hints: [], finishedAt: '2026-12-29T10:00:00.000Z',
    criteria: [{ id: 'R1.1', outcome: 'passed', tests: ['shows the hours'], screenshots: [], recording: null, ...result }],
    checks: CHECKS.map((check) => ({ check, outcome: 'passed', failures: [], ms: 1 })),
    builtBy: { model: 'claude', agentModel: null, attempts: 1 },
    words: { 'R1.1': criterion.text },
    ...change,
  }
}
const outcome = (...all: TaskEvidence[]) => proofOf(criterion, all).outcome

test('a criterion is proven by a passed, named test of its present words, with every check passed', () => {
  const full = evidence()
  assert.deepEqual(proofOf(criterion, [full]), { outcome: 'passed', why: null, evidence: full })
  const checks = full.checks
  const cases: [string, TaskEvidence[], RegExp][] = [
    ['not-tested', [], /^Nothing has tested it yet\.$/],
    ['not-tested', [evidence({ criteria: [] })], /^Nothing has tested it yet\.$/],
    ['not-tested', [evidence({}, { tests: [] })], /^No test covers it\.$/],
    ['not-tested', [evidence({}, { outcome: 'not-tested' })], /^The tests didn't check it\.$/],
    ['failed', [evidence({}, { outcome: 'failed' })], /^Its tests failed\.$/],
    ['not-tested', [evidence({ words: { 'R1.1': 'The page shows the address' } })], /^It has changed since it was tested\.$/],
    ['not-tested', [evidence({ words: undefined })], /^The result doesn't say what was tested\.$/],
    ['not-tested', [evidence({ checks: checks.slice(1) })], /^The scope check didn't run\.$/],
    ['not-tested', [evidence({ checks: checks.map((each) => (each.check === 'design' ? { ...each, outcome: 'not-run' } : each)) })], /^The design check didn't run\.$/],
    ['failed', [evidence({ checks: [...checks, { check: 'unit', outcome: 'failed', failures: [], ms: 1 }] })], /^The unit check failed\.$/],
  ]
  for (const [expected, all, why] of cases) {
    const proof = proofOf(criterion, all)
    assert.equal(proof.outcome, expected)
    assert.match(proof.why!, why)
  }
})

test('only the newest result counts, wherever it stands in the list', () => {
  const old = evidence()
  const broken = evidence({ task: 'T2', finishedAt: '2026-12-29T11:00:00.000Z' }, { outcome: 'failed' })
  const mended = evidence({ task: 'T3', finishedAt: '2026-12-29T12:00:00.000Z' })
  assert.equal(outcome(broken, old), 'failed')
  assert.equal(outcome(mended, old, broken), 'passed')
})

test('one result with two answers for a criterion counts as the worse one', () => {
  const [passed] = evidence().criteria
  assert.equal(outcome(evidence({ criteria: [{ ...passed!, outcome: 'failed' }, passed!] })), 'failed')
  assert.equal(outcome(evidence({ criteria: [passed!, { ...passed!, outcome: 'not-tested' }] })), 'not-tested')
})

test('what only a person can judge is never passed', () => {
  assert.deepEqual(proofOf({ ...criterion, test: 'by-hand' }, [evidence()]), { outcome: 'by-hand', why: 'Only a person can judge it.', evidence: evidence() })
})
