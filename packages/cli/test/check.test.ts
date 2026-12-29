import assert from 'node:assert/strict'
import { test } from 'node:test'
import { printEnd } from '../src/check.ts'

test('the end of studio check never passes over a test that nobody has seen failing', (t) => {
  const { mock } = t.mock.method(console, 'log', () => {})
  const said = (neverFailed: string[]) => {
    mock.resetCalls()
    printEnd({ name: null, checks: [], unbuilt: [], neverFailed, byHand: [] }, true)
    return mock.calls.map((call) => call.arguments[0])
  }
  assert.deepEqual(said([]), ['\nEvery check passed.'])
  assert.deepEqual(said(['R1.1', 'R2.1']), ['\nEvery check passed.', 'These tests pass, but nobody has seen them fail, because you said that it works already: R1.1, R2.1'])
})
