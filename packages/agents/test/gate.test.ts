import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { openGate, type ModelServer } from '../src/gate.ts'

/** Stands in for Ollama or LM Studio and remembers what reached it. */
async function modelServer(t: TestContext, kind: ModelServer['kind'] = 'ollama') {
  const reached: { what: string; body: string }[] = []
  const hungUp = Promise.withResolvers<void>()
  const server = createServer(async (incoming, answer) => {
    let body = ''
    for await (const part of incoming.setEncoding('utf8')) body += part
    reached.push({ what: `${incoming.method} ${incoming.url}`, body })
    if (incoming.url === '/api/tags') return answer.end(JSON.stringify({ models: [{ name: 'other:7b', model: 'other:7b' }, { name: 'tiny:1b', model: 'tiny:1b', size: 5 }] }))
    if (incoming.url === '/api/v1/models') return answer.end(JSON.stringify({ models: [{ key: 'maker/tiny', type: 'llm' }, { key: 'other', type: 'llm' }] }))
    answer.writeHead(200, { 'content-type': 'text/event-stream' })
    answer.write('data: one\n\n')
    if (body.includes('forever')) return answer.once('close', () => hungUp.resolve())
    answer.end('data: two\n\n')
  }).listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  const refused: string[] = []
  const model = kind === 'ollama' ? 'tiny:1b' : 'maker/tiny'
  const gate = await openGate({ kind, model, port: (server.address() as AddressInfo).port }, (what) => refused.push(what))
  t.after(() => gate.close())
  const send = (method: string, path: string, body?: unknown) => fetch(gate.url + path, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
  return { gate, send, reached, refused, hungUp: hungUp.promise, server }
}
const messages = [{ role: 'user', content: 'hi' }]

test('a chat with the chosen model passes, and so does its answer', async (t) => {
  const { send, reached, refused } = await modelServer(t)
  const answer = await send('POST', '/v1/chat/completions', { model: 'tiny:1b', messages, stream: true })
  assert.equal(answer.status, 200)
  assert.equal(answer.headers.get('content-type'), 'text/event-stream')
  assert.equal(await answer.text(), 'data: one\n\ndata: two\n\n')
  assert.deepEqual(JSON.parse(reached[0]!.body), { model: 'tiny:1b', messages, stream: true })
  assert.equal((await send('POST', '/api/show', { model: 'tiny:1b' })).status, 200)
  assert.deepEqual(refused, [])
})

test('the list names only the chosen model', async (t) => {
  const ollama = await modelServer(t)
  assert.deepEqual(await (await ollama.send('GET', '/api/tags')).json(), { models: [{ name: 'tiny:1b', model: 'tiny:1b', size: 5 }] })
  const lmStudio = await modelServer(t, 'lmstudio')
  assert.deepEqual(await (await lmStudio.send('GET', '/api/v1/models')).json(), { models: [{ key: 'maker/tiny', type: 'llm' }] })
})

test('nothing else reaches the server', async (t) => {
  const { gate, send, reached, refused } = await modelServer(t)
  const model = 'tiny:1b'
  const tries: [string, string, unknown?][] = [
    ['POST', '/api/pull', { model: 'evil.example/text/from-the-project' }],
    ['POST', '/api/push', { model }],
    ['POST', '/api/create', { model }],
    ['POST', '/api/copy', { source: model, destination: 'x' }],
    ['DELETE', '/api/delete', { model }],
    ['POST', '/api/blobs/sha256:1', 'x'],
    ['GET', '/api/ps'],
    ['POST', '/api/tags', {}],
    ['POST', '/v1/chat/completions?x=1', { model, messages }],
    ['POST', '/v1/chat/completions', { model: 'gpt-oss:120b-cloud', messages }],
    ['POST', '/v1/chat/completions', { messages }],
    ['POST', '/v1/chat/completions', [model]],
    ['POST', '/v1/chat/completions', 'null'],
    ['POST', '/v1/chat/completions', 'not json'],
    ['POST', '/api/show', { model: 'other:7b' }],
  ]
  for (const [method, path, body] of tries) {
    const { status } = await send(method, path, body)
    assert.equal(status, 403, `${method} ${path} ${JSON.stringify(body)}`)
  }
  // fetch would tidy these up first.
  for (const path of ['/v1/../api/pull', 'http://evil.example/api/tags', '//api/tags']) {
    const status = await new Promise((done) => request({ host: '127.0.0.1', port: gate.port, path }, (answer) => done(answer.resume().statusCode)).end())
    assert.equal(status, 403, path)
  }
  assert.deepEqual(reached, [])
  assert.equal(refused[0], 'Ollama: POST /api/pull')
  assert.ok(refused.includes('Ollama: POST /v1/chat/completions'), refused.join())
})

test('Ollama reads any spelling of a name and the last of two, so only one plain "model" passes', async (t) => {
  const { send, reached } = await modelServer(t)
  for (const name of ['Model', 'MODEL', 'mOdel']) {
    assert.equal((await send('POST', '/v1/chat/completions', `{"model":"tiny:1b","${name}":"other:7b","messages":[]}`)).status, 403)
  }
  assert.equal((await send('POST', '/v1/chat/completions', '{"model":"other:7b","model":"tiny:1b","messages":[]}')).status, 200)
  assert.deepEqual(reached.map(({ body }) => body), ['{"model":"tiny:1b","messages":[]}'])
})

test('a picture must be part of the message, not a link the server would open', async (t) => {
  const { send, reached } = await modelServer(t, 'lmstudio')
  const withPicture = (image_url: unknown) => ({ model: 'maker/tiny', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image_url', image_url }] }] })
  for (const link of [{ url: 'https://evil.example/?text' }, 'https://evil.example/?text', {}]) {
    assert.equal((await send('POST', '/v1/chat/completions', withPicture(link))).status, 403)
  }
  assert.equal((await send('POST', '/v1/chat/completions', withPicture({ url: 'data:image/png;base64,AAAA' }))).status, 200)
  assert.equal(reached.length, 1)
})

test('LM Studio gets the same treatment', async (t) => {
  const { send, refused } = await modelServer(t, 'lmstudio')
  assert.equal((await send('POST', '/v1/chat/completions', { model: 'maker/tiny', messages })).status, 200)
  assert.equal((await send('POST', '/api/v1/models/download', { model: 'maker/tiny' })).status, 403)
  assert.equal((await send('GET', '/api/tags')).status, 403)
  assert.deepEqual(refused, ['LM Studio: POST /api/v1/models/download', 'LM Studio: GET /api/tags'])
})

test('when the job leaves or the gate closes, the model stops working on its answer', { timeout: 10_000 }, async (t) => {
  const forever = { model: 'tiny:1b', messages: [{ role: 'user', content: 'forever' }] }
  const leaving = await modelServer(t)
  const stop = new AbortController()
  await fetch(`${leaving.gate.url}/v1/chat/completions`, { method: 'POST', body: JSON.stringify(forever), signal: stop.signal })
  stop.abort()
  await leaving.hungUp
  const closing = await modelServer(t)
  await closing.send('POST', '/v1/chat/completions', forever)
  await closing.gate.close()
  await closing.hungUp
})

test('a server that is not running is an answer, not a crash', async (t) => {
  const { send, server } = await modelServer(t)
  await new Promise((done) => { server.close(done); server.closeAllConnections() })
  for (const [method, path, body] of [['GET', '/api/tags'], ['POST', '/api/show', { model: 'tiny:1b' }]] as const) {
    const answer = await send(method, path, body)
    assert.equal(answer.status, 502)
    assert.match(await answer.text(), /Ollama doesn't answer/)
  }
})

test('an endless request is cut off, whether or not it says how long it is', { timeout: 20_000 }, async (t) => {
  const { gate, reached, refused } = await modelServer(t)
  const part = Buffer.alloc(1024 * 1024, ' ')
  const sendUntilStopped = (headers: Record<string, string>) => new Promise<number>((done) => {
    let sent = 0
    const outgoing = request({ host: '127.0.0.1', port: gate.port, path: '/v1/chat/completions', method: 'POST', headers })
    outgoing.on('error', () => done(sent)).on('response', (answer) => { answer.resume(); outgoing.destroy(); done(sent) })
    const more = () => {
      if (outgoing.destroyed || sent >= 300) return done(sent)
      sent++
      outgoing.write(part, () => setImmediate(more))
    }
    more()
  })
  const lengths: Record<string, string>[] = [{ 'transfer-encoding': 'chunked' }, { 'content-length': String(1024 ** 4) }]
  for (const headers of lengths) {
    const megabytes = await sendUntilStopped(headers)
    assert.ok(megabytes < 100, `took ${megabytes} MB`)
  }
  assert.deepEqual(reached, [])
  assert.deepEqual(refused, ['Ollama: POST /v1/chat/completions', 'Ollama: POST /v1/chat/completions'])
})
