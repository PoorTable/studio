import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHECKS, isNeverFailed, parseAs, proofOf, proofOfRequirement, TaskEvidence, WIDTHS, type Requirement } from '../src/index.ts'

const criterion = { id: 'R1.1', text: 'The page shows the hours', test: 'browser' as const }
const requirement: Requirement = { id: 'R1', title: 'Hours', text: 'Show the hours', criteria: [criterion] }
const screenshots = WIDTHS.map((width) => ({ file: `R1-${width}.png`, width, label: 'Home' }))

type Result = TaskEvidence['criteria'][number]
const result = (change: Partial<Result> = {}): Result => ({ id: 'R1.1', outcome: 'passed', tests: ['shows the hours'], screenshots, recording: null, ...change })

function evidence(change: Partial<TaskEvidence> = {}): TaskEvidence {
  return {
    task: 'T1', title: 'Hours', module: 'hours', costUsd: null, hints: [], finishedAt: '2026-12-29T10:00:00.000Z',
    criteria: [result()],
    checks: CHECKS.map((check) => ({ check, outcome: 'passed', failures: [], ms: 1 })),
    builtBy: { model: 'claude', agentModel: null, attempts: 1 },
    words: { R1: requirement.text, 'R1.1': criterion.text },
    ...change,
  }
}
const with_ = (check: string, change: Partial<TaskEvidence['checks'][number]>) => evidence().checks.map((each) => (each.check === check ? { ...each, ...change } : each))
const outcome = (...all: TaskEvidence[]) => proofOf(criterion, all).outcome
const later = '2026-12-29T11:00:00.000Z'
const latest = '2026-12-29T12:00:00.000Z'

test('a criterion is proven by a passed, named test of its present words, with every check passed', () => {
  const full = evidence()
  assert.deepEqual(proofOf(criterion, [full]), { outcome: 'passed', why: null, evidence: full })
  const cases: [string, TaskEvidence[], RegExp][] = [
    ['not-tested', [], /^Nothing has tested it yet\.$/],
    ['not-tested', [evidence({ criteria: [] })], /^Nothing has tested it yet\.$/],
    ['not-tested', [evidence({ criteria: [result({ tests: [] })] })], /^No test covers it\.$/],
    ['not-tested', [evidence({ criteria: [result({ tests: ['  '] })] })], /^No test covers it\.$/],
    ['not-tested', [evidence({ criteria: [result({ outcome: 'not-tested' })] })], /^The tests didn't check it\.$/],
    ['failed', [evidence({ criteria: [result({ outcome: 'failed' })] })], /^Its tests failed\.$/],
    ['not-tested', [evidence({ words: { 'R1.1': 'The page shows the address' } })], /^It has changed since it was tested\.$/],
    ['not-tested', [evidence({ words: undefined })], /^The result doesn't say what was tested\.$/],
    ['not-tested', [evidence({ checks: full.checks.slice(1) })], /^The scope check didn't run\.$/],
    ['not-tested', [evidence({ checks: with_('design', { outcome: 'not-run' }) })], /^The design check didn't run\.$/],
    ['failed', [evidence({ checks: [...full.checks, { check: 'unit', outcome: 'failed', failures: [], ms: 1 }] })], /^The unit check failed\.$/],
    ['failed', [evidence({ checks: with_('unit', { failures: ['one test failed'] }) })], /^The unit check failed\.$/],
  ]
  for (const [expected, all, why] of cases) {
    const proof = proofOf(criterion, all)
    assert.equal(proof.outcome, expected, String(why))
    assert.match(proof.why!, why)
  }
})

test('only the newest result counts, wherever it stands in the list', () => {
  const broken = evidence({ task: 'T2', finishedAt: later, criteria: [result({ outcome: 'failed' })] })
  assert.equal(outcome(broken, evidence()), 'failed')
  assert.equal(outcome(evidence({ task: 'T3', finishedAt: latest }), evidence(), broken), 'passed')
  // As text, the first of these comes later.
  assert.equal(outcome(evidence({ finishedAt: '2026-12-29T10:00:00Z' }), { ...broken, finishedAt: '2026-12-29T10:00:00.500Z' }), 'failed')
})

test('when the results contradict each other, the worst one counts', () => {
  assert.equal(outcome(evidence({ criteria: [result({ outcome: 'failed' }), result()] })), 'failed')
  assert.equal(outcome(evidence({ criteria: [result(), result({ outcome: 'not-tested' })] })), 'not-tested')
  const failed = evidence({ task: 'T2', criteria: [result({ outcome: 'failed' })] })
  assert.equal(outcome(failed, evidence()), 'failed')
  assert.equal(outcome(evidence(), failed), 'failed')
})

test('a check that failed in later work counts against everything, until a later result has it passed', () => {
  const other = evidence({ task: 'T2', finishedAt: later, criteria: [], checks: with_('unit', { outcome: 'failed' }) })
  assert.deepEqual(proofOf(criterion, [evidence(), other]).why, 'The unit check failed later, in T2.')
  assert.equal(outcome(evidence(), other), 'failed')
  assert.equal(outcome(evidence(), other, evidence({ task: 'T3', finishedAt: latest, criteria: [] })), 'passed')
})

test('what only a person can judge is never passed', () => {
  assert.deepEqual(proofOf({ ...criterion, test: 'by-hand' }, [evidence()]), { outcome: 'by-hand', why: 'Only a person can judge it.', evidence: evidence() })
})

test('a requirement is proven when all its criteria are, in its present words and with a screenshot at each width', () => {
  assert.deepEqual(proofOfRequirement(requirement, [evidence()]), { outcome: 'passed', why: [], criteria: [{ id: 'R1.1', text: criterion.text, ...proofOf(criterion, [evidence()]) }] })
  const cases: [string, TaskEvidence, string[]][] = [
    ['failed', evidence({ criteria: [result({ outcome: 'failed' })] }), ['Its tests failed.']],
    ['not-tested', evidence({ words: { R1: 'Show the address', 'R1.1': criterion.text } }), ['Its description has changed since it was tested.']],
    ['not-tested', evidence({ words: { 'R1.1': criterion.text } }), ['Its description has changed since it was tested.']],
    ['not-tested', evidence({ criteria: [result({ screenshots: screenshots.slice(1) })] }), ['There is no screenshot at 390 px.']],
    ['not-tested', evidence({ criteria: [result({ screenshots: [] })] }), ['There is no screenshot at 390 px.', 'There is no screenshot at 1280 px.']],
  ]
  for (const [expected, all, why] of cases) {
    const proof = proofOfRequirement(requirement, [all])
    assert.deepEqual([proof.outcome, proof.why], [expected, why])
  }
})

test('a requirement counts the worst of its criteria, and a part for a person keeps it from passing', () => {
  const second = { id: 'R1.2', text: 'The page shows the address', test: 'browser' as const }
  const words = { R1: requirement.text, 'R1.1': criterion.text, 'R1.2': second.text }
  const both = { ...requirement, criteria: [criterion, second] }
  assert.equal(proofOfRequirement(both, [evidence({ words })]).outcome, 'not-tested')
  assert.equal(proofOfRequirement(both, [evidence({ words, criteria: [result(), result({ id: 'R1.2', outcome: 'failed' })] })]).outcome, 'failed')
  // One criterion may show the page for the whole requirement.
  assert.equal(proofOfRequirement(both, [evidence({ words, criteria: [result(), result({ id: 'R1.2', screenshots: [] })] })]).outcome, 'passed')
  const byHand = { ...requirement, criteria: [criterion, { ...second, test: 'by-hand' as const }] }
  assert.deepEqual([proofOfRequirement(byHand, [evidence()]).outcome, proofOfRequirement(byHand, [evidence()]).why], ['by-hand', ['Only a person can judge it.']])
  assert.equal(proofOfRequirement(byHand, []).outcome, 'not-tested')
})

test('a result needs a real time, in the one form that Studio writes', () => {
  assert.equal(parseAs(TaskEvidence, JSON.stringify(evidence())).finishedAt, evidence().finishedAt)
  for (const finishedAt of ['soon', '2026-12-29', '2026-12-29T10:00:00+02:00', '']) {
    assert.throws(() => parseAs(TaskEvidence, JSON.stringify(evidence({ finishedAt }))), /finishedAt/)
  }
})

test('a criterion whose test was never seen failing is a state of its own, and never plain green', () => {
  const waved = evidence({ neverFailed: ['R1.1'] })
  assert.deepEqual(proofOf(criterion, [waved]), { outcome: 'works-already', why: 'Its test passes, but it was never seen failing. A person said that it works already.', evidence: waved })
  assert.equal(proofOfRequirement(requirement, [waved]).outcome, 'works-already')
  assert.equal(outcome(evidence({ neverFailed: ['R1.2'] })), 'passed', 'it is about that one criterion only')
  assert.equal(outcome(evidence({ neverFailed: [] })), 'passed')
})

test('saying that it works already takes no other rule away', () => {
  const waved = (change: Partial<TaskEvidence> = {}) => evidence({ neverFailed: ['R1.1'], ...change })
  assert.equal(outcome(waved({ criteria: [result({ outcome: 'failed' })] })), 'failed')
  assert.equal(outcome(waved({ checks: with_('unit', { outcome: 'failed' }) })), 'failed')
  assert.equal(outcome(waved({ checks: with_('unit', { outcome: 'not-run' }) })), 'not-tested')
  assert.equal(outcome(waved({ words: { R1: requirement.text, 'R1.1': 'Something else' } })), 'not-tested')
  assert.equal(outcome(waved(), evidence({ task: 'T2', criteria: [], checks: with_('code', { outcome: 'failed' }), finishedAt: later })), 'failed')
  assert.equal(proofOfRequirement(requirement, [waved({ criteria: [result({ screenshots: [] })] })]).outcome, 'not-tested')
  assert.equal(proofOfRequirement({ ...requirement, text: 'Other words' }, [waved()]).outcome, 'not-tested')
})

test('only the newest result says whether a test was ever seen failing', () => {
  const waved = evidence({ neverFailed: ['R1.1'] })
  assert.equal(isNeverFailed('R1.1', [waved]), true)
  assert.equal(isNeverFailed('R1.1', [waved, evidence({ task: 'T2', finishedAt: later })]), false)
  assert.equal(isNeverFailed('R1.1', [evidence(), evidence({ task: 'T2', finishedAt: later, neverFailed: ['R1.1'] })]), true)
  assert.equal(isNeverFailed('R1.1', []), false)
  assert.equal(outcome(waved, evidence({ task: 'T2', finishedAt: later })), 'passed')
})

test('a result from before this state reads as it did, and one that needed no building can say so', () => {
  const old = JSON.parse(JSON.stringify(evidence()))
  assert.ok(!('neverFailed' in parseAs(TaskEvidence, JSON.stringify(old))))
  assert.equal(parseAs(TaskEvidence, JSON.stringify({ ...old, neverFailed: ['R1.1'], builtBy: { model: 'claude', agentModel: null, attempts: 0 } })).builtBy.attempts, 0)
})
