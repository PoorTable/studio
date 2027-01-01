import assert from 'node:assert/strict'
import { test, mock } from 'node:test'
import { ActionError, type Action, type Brief, type Setup, type SetupAction } from '@studio/project'
import { fakeStudio, openPage, settings } from './fixture.ts'

const brief: Brief = {
  name: null, idea: 'A habit tracker', summary: 'One website you both open.', audience: 'Two people at home',
  pages: [{ path: '/', name: 'Week', purpose: 'See the week' }], data: [],
  requirements: [{ id: 'R1', title: 'Habits', text: 'Add habits', criteria: [{ id: 'R1.1', text: 'A new habit is still there later', test: 'browser' }] }],
  assumptions: [], outOfScope: [],
}

test('each action reaches Studio as it was meant', async (t) => {
  const { put, calls } = await openPage(t)
  const actions: Action[] = [
    { do: 'answer', answer: 'Two buttons, one each' }, { do: 'answer', answer: null }, { do: 'approve-brief', brief },
    { do: 'comment-look', text: 'Softer colors' }, { do: 'approve-look', direction: 2 }, { do: 'help', answer: 'Leave them blank' },
    { do: 'change', text: 'Add a monthly goal' }, { do: 'pause' }, { do: 'continue' }, { do: 'settings', settings },
    { do: 'leave-out', task: 'T4' }, { do: 'works-already', task: 'T12' }, { do: 'check' },
  ]
  for (const action of actions) {
    calls.length = 0
    assert.equal((await put('POST', '/api/apps/twosome/act', action)).status, 204, action.do)
    assert.deepEqual(calls, [['act', 'twosome', action]])
  }
})

test('starts an app with the settings chosen for it', async (t) => {
  const { put, calls } = await openPage(t)
  const localOnly = { ...settings, localOnly: true }
  const answer = await put('POST', '/api/apps', { idea: '  A bakery page ', settings: localOnly })
  assert.deepEqual([answer.status, JSON.parse(answer.text)], [201, { id: 'new-app' }])
  assert.deepEqual(calls, [['create', 'A bakery page', localOnly]])
})

test('changes the defaults and the lessons', async (t) => {
  const { put, get, calls } = await openPage(t)
  assert.equal((await put('PUT', '/api/defaults', settings)).status, 204)
  assert.equal((await put('PUT', '/api/lessons/l%201', { title: 'Name colors', text: 'Use the names from the look.' })).status, 204)
  assert.equal((await put('DELETE', '/api/lessons/l%201')).status, 204)
  assert.deepEqual(calls, [
    ['setDefaults', settings], ['editLesson', 'l 1', { title: 'Name colors', text: 'Use the names from the look.' }], ['removeLesson', 'l 1'],
  ])
  assert.deepEqual(JSON.parse((await get('/api/lessons')).text), { lessons: [], problem: 'The search index is damaged.' })
  assert.equal(JSON.parse((await get('/api/models')).text)[0].company, 'Anthropic')
})

test('the settings for new apps may leave steps without a model, as they are before the first choice, but an app may not', async (t) => {
  const { put, calls } = await openPage(t)
  const unchosen = { ...settings, models: { questions: [], design: [], planning: [], tests: [], building: [] } }
  assert.equal((await put('PUT', '/api/defaults', unchosen)).status, 204)
  assert.deepEqual(calls, [['setDefaults', unchosen]])
  const answer = await put('POST', '/api/apps/twosome/act', { do: 'settings', settings: unchosen })
  assert.equal(answer.status, 422)
  assert.match(JSON.parse(answer.text).error, /Choose a model for every step\./)
})

test('refuses anything of the wrong form before it reaches Studio', async (t) => {
  const { put, calls } = await openPage(t)
  const cloudKey = { model: 'claude', localModel: null, passEnv: ['sk-ant-secret-value'] }
  const wrong: [string, string, unknown][] = [
    ['POST', '/api/apps/twosome/act', { do: 'publish' }],
    ['POST', '/api/apps/twosome/act', { do: 'pause', extra: true }],
    ['POST', '/api/apps/twosome/act', { do: 'answer' }],
    ['POST', '/api/apps/twosome/act', { do: 'answer', answer: '   ' }],
    ['POST', '/api/apps/twosome/act', { do: 'approve-look', direction: '1' }],
    ['POST', '/api/apps/twosome/act', { do: 'approve-brief', brief: { ...brief, requirements: [] } }],
    ['POST', '/api/apps/twosome/act', { do: 'settings', settings: { ...settings, limits: { ...settings.limits, costUsd: -1 } } }],
    ['POST', '/api/apps/twosome/act', { do: 'settings', settings: { ...settings, models: { ...settings.models, building: [] } } }],
    ['POST', '/api/apps/twosome/act', { do: 'works-already' }],
    ['POST', '/api/apps/twosome/act', { do: 'leave-out', task: '../T1' }],
    ['POST', '/api/apps/twosome/act', { do: 'leave-out', task: 'T1', brief }],
    ['POST', '/api/apps/twosome/act', []],
    ['POST', '/api/apps', { idea: '' }],
    ['PUT', '/api/defaults', { ...settings, models: { ...settings.models, building: [cloudKey] } }],
    ['PUT', '/api/lessons/one', { title: '', text: 'x' }],
  ]
  for (const [method, path, body] of wrong) {
    const answer = await put(method, path, body)
    assert.equal(answer.status, 422, JSON.stringify(body))
    assert.equal(typeof JSON.parse(answer.text).error, 'string')
    assert.doesNotMatch(answer.text, /sk-ant/)
  }
  assert.deepEqual(calls, [])
})

test('refuses bodies that are too large, not JSON or not labelled as JSON', async (t) => {
  const { put, port, own, origin, calls, get } = await openPage(t)
  const { send } = await import('./fixture.ts')
  const large = await put('POST', '/api/apps', { idea: 'x'.repeat(2_000_000) }).catch(() => null)
  assert.ok(large === null || large.status === 413)
  const endless = await send(port, 'POST', '/api/apps', { ...own, origin, 'content-type': 'application/json', 'transfer-encoding': 'chunked' }, 'x'.repeat(2_000_000)).catch(() => null)
  assert.ok(endless === null || endless.status === 413)
  assert.equal((await send(port, 'POST', '/api/apps', { ...own, origin, 'content-type': 'application/json' }, '{"idea":')).status, 400)
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', undefined]) {
    assert.equal((await send(port, 'POST', '/api/apps', { ...own, origin, ...(type && { 'content-type': type }) }, '{"idea":"a"}')).status, 415)
  }
  assert.deepEqual(calls, [])
  assert.equal((await get('/')).status, 200)
})

test('refuses unknown apps, addresses and methods', async (t) => {
  const { put, get, calls } = await openPage(t)
  assert.equal((await put('POST', '/api/apps/other/act', { do: 'pause' })).status, 404)
  assert.equal((await put('POST', '/api/other', {})).status, 404)
  assert.equal((await get('/api/apps')).status, 404)
  assert.equal((await put('DELETE', '/')).status, 404)
  assert.deepEqual(calls, [])
})

test('passes on what Studio says about an action, and keeps other errors to itself', async (t) => {
  const fake = fakeStudio()
  const { put } = await openPage(t, fake)
  fake.studio.act = async () => { throw new ActionError('The brief is approved already.') }
  const known = await put('POST', '/api/apps/twosome/act', { do: 'pause' })
  assert.deepEqual([known.status, JSON.parse(known.text)], [409, { error: 'The brief is approved already.' }])

  const print = mock.method(console, 'error', () => {})
  t.after(() => print.mock.restore())
  fake.studio.act = async () => { throw new Error('/secret/path \u001b[31mred') }
  const unknown = await put('POST', '/api/apps/twosome/act', { do: 'pause' })
  assert.equal(unknown.status, 500)
  assert.doesNotMatch(unknown.text, /secret/)
  assert.match(String(print.mock.calls[0]!.arguments[0]), /\/secret\/path/)
  assert.doesNotMatch(String(print.mock.calls[0]!.arguments[0]), /\u001b/)
})

test('sets things up only as the page offers it, and has no place for a key', async (t) => {
  const asked: SetupAction[] = []
  const setup: Setup = { state: async () => ({ needs: [], models: [] }), act: async (action) => void asked.push(action), close: async () => {} }
  const { get, put } = await openPage(t, fakeStudio(), setup)
  assert.deepEqual(JSON.parse((await get('/api/setup')).text), { needs: [], models: [] })
  const actions: SetupAction[] = [
    { do: 'install', need: 'opencode' }, { do: 'sign-in', model: 'chatgpt' }, { do: 'test', model: 'local', test: 'fit', localModel: 'qwen3:8b' },
    { do: 'test', model: 'claude', test: 'escape', localModel: null }, { do: 'stop', what: 'test', of: 'claude' },
  ]
  for (const action of actions) assert.equal((await put('POST', '/api/setup', action)).status, 204)
  assert.deepEqual(asked, actions)
  for (const wrong of [
    { do: 'install', need: '../x' }, { do: 'install', need: 'opencode', command: 'rm' }, { do: 'save-key', model: 'claude', key: 'sk-made-up-1' },
    { do: 'sign-in', model: 'chatgpt', key: 'sk-made-up-1' }, { do: 'test', model: 'claude', test: 'other', localModel: null },
  ]) {
    const { status, text } = await put('POST', '/api/setup', wrong)
    assert.equal(status, 422, JSON.stringify(wrong))
    assert.doesNotMatch(text, /sk-made-up/)
  }
  assert.equal(asked.length, actions.length)
})

test('a Studio without a setup offers none', async (t) => {
  const { get, put } = await openPage(t)
  assert.equal((await get('/api/setup')).status, 404)
  assert.equal((await put('POST', '/api/setup', { do: 'install', need: 'opencode' })).status, 404)
})
