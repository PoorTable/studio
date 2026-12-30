import assert from 'node:assert/strict'
import { get as httpGet, type OutgoingHttpHeaders } from 'node:http'
import { ReadableStream as NodeStream } from 'node:stream/web'
import { test, type TestContext } from 'node:test'
import type { Look, TaskState } from '@studio/project'
import { follow, type Link } from '../browser/connection.ts'
import { eventsIn } from '../browser/read-events.ts'
import { appState, fakeStudio, openPage, settings } from './fixture.ts'

const colors = {
  background: '#ffd84d', surface: '#fff3c2', text: '#2b1608', 'text-muted': '#5b3a1e', border: '#e0b52e', primary: '#c8321f', 'on-primary': '#ffffff',
  accent: '#1d4f9c', 'on-accent': '#ffffff', danger: '#a01010', 'on-danger': '#ffffff', success: '#1c6b34', focus: '#1d4f9c',
}
const direction = (name: string) => ({ name, idea: 'Bright', productName: 'Twosome', voice: ['Warm'], colors, fonts: { heading: 'Nunito', body: 'Nunito' }, corners: 'soft' as const, density: 'normal' as const })
const proposal: Look = { directions: [direction('Kitchen wall'), direction('Night in')], screen: [{ part: 'footer', text: 'a' }, { part: 'footer', text: 'b' }] }
const part = (id: string, status: TaskState['status']): TaskState => ({ id, title: id, status, attempt: 1, model: 'claude', checks: [], evidence: null })

/** Reads events one at a time, as the page does. */
async function events(t: TestContext, port: number, own: OutgoingHttpHeaders, path: string) {
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    const sent = httpGet({ host: '127.0.0.1', port, path, headers: own, agent: false }, resolve).on('error', reject)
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
  const { port, own, changed } = await openPage(t, fake)
  const next = await events(t, port, own, '/api/events?app=twosome')
  const home = await next()
  assert.equal(home.event, 'home')
  assert.deepEqual(home.data.defaults, settings)
  assert.deepEqual(home.data.apps.map((app: any) => [app.id, app.name, app.parts]), [['twosome', 'Twosome', { done: 1, all: 2, stuck: 0 }], ['other', 'Other', null]])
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

test('a stop is sent at once, also in the middle of many other changes', async (t) => {
  const fake = fakeStudio([appState({ doing: 'Designing looks' })])
  const { port, own, changed } = await openPage(t, fake)
  const next = await events(t, port, own, '/api/events?app=twosome')
  const busy = setInterval(changed, 5, 'twosome')
  t.after(() => clearInterval(busy))
  await next()
  await next()
  fake.apps[0] = appState({ running: false, needsYou: true, waiting: { for: 'problem', detail: 'Try again' } })
  changed('twosome')
  const stopped = performance.now()
  for (;;) if ((await next()).data.waiting?.for === 'problem') break
  const took = performance.now() - stopped
  assert.ok(took < 1000, `took ${Math.round(took)} ms`)
})

/** Only as much of a browser tab as the connection needs. */
function tab(t: TestContext, port: number, own: Record<string, string>) {
  const events = new EventTarget()
  const page = Object.assign(new EventTarget(), { hidden: false })
  const given: Record<string, unknown> = {
    document: page, addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    fetch: (path: string, { signal }: RequestInit) => new Promise((resolve, reject) => {
      httpGet({ host: '127.0.0.1', port, path, headers: own, agent: false, signal: signal! }, (response) => {
        response.on('error', () => {})
        resolve({ status: response.statusCode, ok: true, body: NodeStream.from(response) })
      }).on('error', reject)
    }),
  }
  const before = Object.keys(given).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  for (const [name, value] of Object.entries(given)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  let stop = () => {}
  t.after(() => {
    stop()
    for (const [name, old] of before) old ? Object.defineProperty(globalThis, name, old) : Reflect.deleteProperty(globalThis, name)
  })
  return { follow: (...how: Parameters<typeof follow>) => { stop = follow(...how) }, show(isShown: boolean) { page.hidden = !isShown; page.dispatchEvent(new Event('visibilitychange')) } }
}

test('a page that was hidden while Studio stopped shows it as soon as it is seen again', async (t) => {
  const fake = fakeStudio([appState({ doing: 'Designing looks' })])
  const { port, own, changed } = await openPage(t, fake)
  const page = tab(t, port, own)
  const [seen, links]: [any[], Link[]] = [[], []]
  page.follow('/api/events?app=twosome', (link) => links.push(link), (event, data) => { if (event === 'app') seen.push(data.waiting?.for ?? data.doing) })
  await t.waitFor(() => assert.deepEqual(seen, ['Designing looks']))
  page.show(false)
  fake.apps[0] = appState({ running: false, waiting: { for: 'problem', detail: 'Try again' } })
  changed('twosome')
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.deepEqual(seen, ['Designing looks'], 'a hidden page leaves its connection to others')

  const back = performance.now()
  page.show(true)
  await t.waitFor(() => assert.equal(seen.at(-1), 'problem'), { interval: 5 })
  const took = performance.now() - back
  assert.ok(took < 1000, `took ${Math.round(took)} ms`)
  assert.ok(!links.includes('lost'), `${links}`)
})

test('many changes at once become one event', async (t) => {
  const fake = fakeStudio()
  const { port, own, changed } = await openPage(t, fake)
  const next = await events(t, port, own, '/api/events?app=twosome')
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
  const { port, own, put } = await openPage(t, fake)
  const next = await events(t, port, own, '/api/events?app=gone')
  assert.deepEqual((await next()).data.apps, [])
  assert.deepEqual(await next(), { event: 'app', data: null })
  await put('PUT', '/api/defaults', settings)
  assert.equal((await next()).event, 'home')
})

test('the page only gets addresses of confined sites on this computer, under a name that never sees its cookie', async (t) => {
  const fake = fakeStudio()
  const { port, own, changed } = await openPage(t, fake)
  const next = await events(t, port, own, '/api/events?app=twosome')
  await next()
  await next()
  const shown = async (preview: string | null, pages: string[]) => {
    fake.apps[0] = appState({ preview, look: { proposal, changed: [], pages, approved: null } })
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
    appState({ look: { proposal, changed: [], pages: [], approved: 1 }, waiting: { for: 'limit', detail: 'x' } }),
    appState({ id: 'b', look: null }),
  ])
  const { port, own } = await openPage(t, fake)
  const { data } = await (await events(t, port, own, '/api/events'))()
  assert.deepEqual(data.apps[0].look, { background: '#ffd84d', primary: '#c8321f', accent: '#1d4f9c', corners: 'soft' })
  assert.equal(data.apps[0].waitingFor, 'limit')
  assert.deepEqual([data.apps[1].look, data.apps[1].waitingFor], [null, null])
})

test('a page that reads slowly gets the newest state later, without piling up work', async (t) => {
  const warnings: string[] = []
  const note = ({ message }: Error) => void warnings.push(message)
  process.on('warning', note)
  t.after(() => void process.off('warning', note))
  const fake = fakeStudio()
  const large = (n: number) => appState({ minutes: n, conversation: [{ from: 'studio', text: 'x'.repeat(8_000_000), at: '' }] })
  fake.apps[0] = large(0)
  const { port, own, changed } = await openPage(t, fake)
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    const sent = httpGet({ host: '127.0.0.1', port, path: '/api/events?app=twosome', headers: own, agent: false }, resolve).on('error', reject)
    t.after(() => void sent.destroy())
  })
  response.pause()
  for (let n = 1; n <= 14; n++) {
    fake.apps[0] = large(n)
    changed('twosome')
    await new Promise((resolve) => setTimeout(resolve, 70))
  }
  assert.deepEqual(warnings, [])
  const seen: number[] = []
  for await (const { event, data } of eventsIn(NodeStream.from(response) as ReadableStream<Uint8Array>)) {
    if (event === 'app') seen.push(data.minutes)
    if (seen.at(-1) === 14) break
  }
  assert.ok(seen.length <= 4, `${seen}`)
})

test('the page reads events however the connection cuts them', async () => {
  const sent = Buffer.from('event: home\ndata: {"a":"é€😀"}\n\nevent: app\ndata: null\n\nevent: app\ndata: {"cut":')
  for (const size of [1, 2, 3, 7, 1000]) {
    const parts = Array.from({ length: Math.ceil(sent.length / size) }, (_, n) => new Uint8Array(sent.subarray(n * size, (n + 1) * size)))
    const seen = await Array.fromAsync(eventsIn(NodeStream.from(parts) as ReadableStream<Uint8Array>))
    assert.deepEqual(seen, [{ event: 'home', data: { a: 'é€😀' } }, { event: 'app', data: null }])
  }
})
