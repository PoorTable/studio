import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ModelChoice } from '@studio/project'
import type { Outcome } from '../src/events.ts'
import { decide, type Try } from '../src/policy.ts'

const model = (id: string, localModel: string | null = null): ModelChoice => ({ model: id, localModel, passEnv: [] })
const [red, blue, home] = [model('red'), model('blue'), model('local', 'tiny')]
const any = (_: ModelChoice) => true
const onlyHome = (choice: ModelChoice) => choice.model === 'local'

const tries = (...list: [ModelChoice, Outcome, string?][]): Try[] =>
  list.map(([choice, outcome, problem = 'it broke']) => ({ model: choice, outcome, problems: [problem], draft: null, hints: [] }))
const decided = (history: Try[], models: ModelChoice[], mayUse = any, attempts = 3) => decide(history, models, attempts, mayUse)

test('starts with the first model', () => {
  assert.deepEqual(decided([], [red, blue]), { do: 'try', model: red, attempt: 1 })
})

test('the same model tries again until its attempts are used up, then the next one starts from one', () => {
  assert.deepEqual(decided(tries([red, 'failed'], [red, 'failed']), [red, blue]), { do: 'try', model: red, attempt: 3 })
  assert.deepEqual(decided(tries([red, 'failed'], [red, 'failed'], [red, 'failed']), [red, blue]), { do: 'try', model: blue, attempt: 1 })
  assert.deepEqual(decided(tries([red, 'failed']), [red, blue], any, 1), { do: 'try', model: blue, attempt: 1 })
})

test('gives up when every model has used its attempts, and says who tried and what stood in the way', () => {
  const history = tries([red, 'failed', 'first'], [blue, 'failed', 'last'])
  assert.deepEqual(decided(history, [red, blue], any, 1), {
    do: 'give-up', tried: [{ model: 'red', times: 1 }, { model: 'blue', times: 1 }], problems: ['last'], unavailable: [],
  })
})

test('a model that is down is skipped at once, without using up attempts', () => {
  assert.deepEqual(decided(tries([red, 'failed'], [red, 'unavailable']), [red, blue]), { do: 'try', model: blue, attempt: 1 })
})

test('pauses when no model is left that works, and names each reason', () => {
  const history = tries([red, 'unavailable', 'out of credit'], [home, 'unavailable', 'not installed'])
  assert.deepEqual(decided(history, [red, home]), { do: 'pause', for: 'problem', detail: 'red: out of credit\ntiny: not installed' })
})

test('gives up instead of pausing when one model failed and the other is down', () => {
  const decision = decided(tries([red, 'failed'], [blue, 'unavailable', 'out of credit']), [red, blue], any, 1)
  assert.equal(decision.do, 'give-up')
  assert.deepEqual(decision.do === 'give-up' && decision.unavailable, ['blue: out of credit'])
})

test('a missing sign-in pauses instead of spending money on the next model', () => {
  assert.deepEqual(decided(tries([red, 'no-sign-in', 'sign in with X']), [red, blue]), { do: 'pause', for: 'sign-in', detail: 'red: sign in with X' })
})

test('a job that was cut off counts for nothing', () => {
  assert.deepEqual(decided(tries([red, 'uncounted'], [red, 'uncounted'], [red, 'uncounted']), [red]), { do: 'try', model: red, attempt: 1 })
})

test('only allowed models are ever picked, also as a fallback', () => {
  assert.deepEqual(decided([], [red, home], onlyHome), { do: 'try', model: home, attempt: 1 })
  const failed = tries([home, 'failed'], [home, 'failed'], [home, 'failed'])
  assert.equal(decided(failed, [home, red], onlyHome).do, 'give-up')
  assert.equal(decided(tries([home, 'unavailable']), [home, red], onlyHome).do, 'pause')
  const none = decided([], [red, blue], onlyHome)
  assert.ok(none.do === 'pause' && none.for === 'problem' && /local only/.test(none.detail))
})

test('pauses when no model is chosen', () => {
  const none = decided([], [])
  assert.ok(none.do === 'pause' && /Choose/.test(none.detail))
})

test('two local models are two models', () => {
  const other = model('local', 'big')
  assert.deepEqual(decided(tries([home, 'failed']), [home, other], any, 1), { do: 'try', model: other, attempt: 1 })
})
