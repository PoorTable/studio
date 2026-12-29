import assert from 'node:assert/strict'
import { get as httpGet } from 'node:http'
import { test, type TestContext } from 'node:test'
import type { Look, TaskState } from '@studio/project'
import { appState, fakeStudio, openPage, settings } from './fixture.ts'

const colors = {
  background: '#ffd84d', surface: '#fff3c2', text: '#2b1608', 'text-muted': '#5b3a1e', border: '#e0b52e', primary: '#c8321f', 'on-primary': '#ffffff',
  accent: '#1d4f9c', 'on-accent': '#ffffff', danger: '#a01010', 'on-danger': '#ffffff', success: '#1c6b34', focus: '#1d4f9c',
}
const direction = (name: string) => ({ name, idea: 'Bright', productName: 'Twosome', voice: ['Warm'], colors, fonts: { heading: 'Nunito', body: 'Nunito' }, corners: 'soft' as const, density: 'normal' as const })
const proposal: Look = { directions: [direction('Kitchen wall'), direction('Night in')], screen: [{ part: 'footer', text: 'a' }, { part: 'footer', text: 'b' }] }
const part = (id: string, status: TaskState['status']): TaskState => ({ id, title: id, status, attempt: 1, model: 'claude', checks: [], evidence: null })

/** Reads events one at a time, as the page does. */
async function events(t: TestContext, port: number, cookie: string, path: string) {
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    const sent = httpGet({ host: '127.0.0.1', port, path, headers: { cookie }, agent: false }, resolve).on('error', reject)
    t.after(() => void sent.destroy())
  })
  assert.equal(response.headers['content-type'], 'text/event-stream; charset=utf-8')
  response.setEncoding('utf8').on('error', () => {})
  let text = ''
  const parts = response[Symbol.asyncIterator]()
  return async (): Promise<{ event: string; data: any }> => {
    while (!text.includes('\n\n')) text += (await parts.next()).value
    const end = text.indexOf('\n\n')
    const [event, data] = text.slice(0, end).split('\n')
    text = text.slice(end + 2)
    return { event: event!.replace('event: ', ''), data: JSON.parse(data!.replace('data: ', '')) }
  }
}

test('state arrives by event: at once, and again with every change', async (t) => {
  const fake = fakeStudio([appState({ tasks: [part('T1', 'done'), part('T2', 'building')] }), appState({ id: 'other', name: 'Other' })])
  const { port, cookie, changed } = await openPage(t, fake)
  const next = await events(t, port, cookie, '/api/events?app=twosome')
  const home = await next()
  assert.equal(home.event, 'home')
  assert.deepEqual(home.data.defaults, settings)
  assert.deepEqual(home.data.apps.map((app: any) => [app.id, app.name, app.parts]), [['twosome', 'Twosome', { done: 1, all: 2 }], ['other', 'Other', null]])
  const first = await next()
  assert.deepEqual([first.event, first.data.id, first.data.doing], ['app', 'twosome', null])

  fake.apps[0] = appState({ doing: 'Building \u2028 "Week"\nand more' })
  changed('twosome')
  assert.equal((await next()).event, 'home')
  assert.equal((await next()).data.doing, 'Building \u2028 "Week"\nand more')

  // Another app only changes the overview.
  fake.apps[1] = appState({ id: 'other', name: 'Renamed' })
  changed('other')
  const overview = await next()
  assert.deepEqual([overview.event, overview.data.apps[1].name], ['home', 'Renamed'])
})

test('many changes at once become one event', async (t) => {
  const fake = fakeStudio()
  const { port, cookie, changed } = await openPage(t, fake)
  const next = await events(t, port, cookie, '/api/events?app=twosome')
  await next()
  await next()
  for (let minutes = 1; minutes <= 50; minutes++) {
    fake.apps[0] = appState({ minutes })
    changed('twosome')
  }
  await next()
  assert.equal((await next()).data.minutes, 50)
})

test('new defaults and an app that is gone also arrive', async (t) => {
  const fake = fakeStudio([])
  const { port, cookie, put } = await openPage(t, fake)
  const next = await events(t, port, cookie, '/api/events?app=gone')
  assert.deepEqual((await next()).data.apps, [])
  assert.deepEqual(await next(), { event: 'app', data: null })
  await put('PUT', '/api/defaults', settings)
  assert.equal((await next()).event, 'home')
})

test('the page only gets addresses of confined sites on this computer, under a name that never sees its cookie', async (t) => {
  const fake = fakeStudio()
  const { port, cookie, changed } = await openPage(t, fake)
  const next = await events(t, port, cookie, '/api/events?app=twosome')
  await next()
  await next()
  const shown = async (preview: string | null, pages: string[]) => {
    fake.apps[0] = appState({ preview, look: { proposal, pages, approved: null } })
    changed('twosome')
    await next()
    const { data } = await next()
    return [data.preview, data.look.pages]
  }
  assert.deepEqual(await shown('http://127.0.0.1:51234', ['http://127.0.0.1:51234/look/1', 'http://localhost:51234/look/2']),
    ['http://localhost:51234/', ['http://localhost:51234/look/1', 'http://localhost:51234/look/2']])
  assert.deepEqual(await shown('javascript:alert(1)', ['https://evil.example/', `http://127.0.0.1:${port}/`]), [null, [null, null]])
  assert.deepEqual(await shown('http://127.0.0.1.evil.example:1/', ['http://user:pass@127.0.0.1:51234/', 'not an address']), [null, [null, null]])
})

test('the overview takes colors from the look, and says what an app waits for', async (t) => {
  const fake = fakeStudio([
    appState({ look: { proposal, pages: [], approved: 1 }, waiting: { for: 'limit', detail: 'x' } }),
    appState({ id: 'b', look: null }),
  ])
  const { port, cookie } = await openPage(t, fake)
  const { data } = await (await events(t, port, cookie, '/api/events'))()
  assert.deepEqual(data.apps[0].look, { background: '#ffd84d', primary: '#c8321f', accent: '#1d4f9c', corners: 'soft' })
  assert.equal(data.apps[0].waitingFor, 'limit')
  assert.deepEqual([data.apps[1].look, data.apps[1].waitingFor], [null, null])
})
