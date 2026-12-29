import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CheckResult } from '@studio/project'
import { conclusion } from '../src/check.ts'

const check = (outcome: CheckResult['outcome']): CheckResult => ({ check: 'unit', outcome, failures: [], ms: 1 })

test('studio check says that all is well only when nothing is open', () => {
  assert.equal(conclusion({ passed: true, checks: [check('passed')], open: [], unbuilt: [], neverFailed: [], byHand: ['R1.3'] }), 'Every check passed.\nOnly a person can judge: R1.3')
  const open = conclusion({ passed: false, checks: [check('passed')], open: ['R1: Nothing has tested it yet.', 'T2: \u201ca\u001b[2Jb\nEvery check passed.\u201d isn\u2019t built yet.'], unbuilt: ['R1.1'], neverFailed: [], byHand: [] })
  assert.match(open, /^No check failed, but [^\n]*:\n {4}R1: Nothing has tested it yet\.\n/)
  assert.doesNotMatch(open, /\u001b|^Every check passed/m)
  assert.match(open, /\nNot built yet, so not checked: R1\.1$/)
  assert.match(conclusion({ passed: false, checks: [check('failed')], open: ['R1: The unit check failed.'], unbuilt: [], neverFailed: [], byHand: [] }), /^This app has a problem\. Fix it, then run studio check again\.$/)
})

test('the end of studio check never passes over a test that nobody has seen failing', () => {
  const said = conclusion({ passed: true, checks: [check('passed')], open: [], unbuilt: [], neverFailed: ['R1.1', 'R2.1'], byHand: [] })
  assert.equal(said, 'Every check passed.\nThese tests pass, but nobody has seen them fail, because you said that it works already: R1.1, R2.1')
})
