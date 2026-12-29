import assert from 'node:assert/strict'
import { test } from 'node:test'
import { servePage } from '../src/index.ts'
import { fakeStudio, openPage, send } from './fixture.ts'

test('the address works once, sets a strict cookie and takes the key out of the address', async (t) => {
  const { address, opened, port, cookie, get } = await openPage(t)
  assert.equal(address.hostname, '127.0.0.1')
  assert.ok(address.searchParams.get('key')!.length >= 32)
  assert.deepEqual([opened.status, opened.headers.location], [303, '/'])
  assert.match(opened.headers['set-cookie']![0]!, /; HttpOnly; SameSite=Strict(;|$)/)
  assert.doesNotMatch(cookie, new RegExp(address.searchParams.get('key')!))

  const again = await send(port, 'GET', address.pathname + address.search)
  assert.equal(again.status, 403)
  assert.equal(again.headers['set-cookie'], undefined)
  assert.match(again.text, /works only once/)

  // The same browser may open it again, from its history for example.
  assert.equal((await get(address.pathname + address.search)).headers.location, '/')
  assert.equal((await get('/')).status, 200)
})

test('refuses everything without the cookie', async (t) => {
  const { port, origin, cookie, calls } = await openPage(t)
  const [name] = cookie.split('=')
  for (const path of ['/', '/page/main.ts', '/page/style.css', '/api/events', '/api/models', '/api/lessons', '/evidence/twosome/T1/a.png', '/?key=', '/?key=wrong', '/nothing']) {
    assert.equal((await send(port, 'GET', path)).status, 403, path)
    assert.equal((await send(port, 'GET', path, { cookie: `${name}=wrong` })).status, 403, path)
  }
  const refused = await send(port, 'POST', '/api/apps/twosome/act', { origin, 'content-type': 'application/json' }, '{"do":"pause"}')
  assert.equal(refused.status, 403)
  assert.deepEqual(calls, [])
})

test('refuses other host names, even for the right computer', async (t) => {
  const { port, get, address } = await openPage(t)
  for (const host of [`localhost:${port}`, `evil.example:${port}`, '127.0.0.1', `127.0.0.1:${port + 1}`, `127.0.0.1:${port}.evil.example`]) {
    assert.equal((await get('/', { host })).status, 403, host)
  }
  const other = await servePage(fakeStudio().studio)
  t.after(() => other.close())
  const unopened = new URL(other.url)
  assert.equal((await send(Number(unopened.port), 'GET', unopened.pathname + unopened.search, { host: 'evil.example' })).status, 403)
  // That attempt didn't use up the key.
  assert.equal((await send(Number(unopened.port), 'GET', unopened.pathname + unopened.search)).status, 303)
  assert.notEqual(address.search, unopened.search)
})

test('refuses other websites, and changes that don\'t say where they come from', async (t) => {
  const { get, put, port, cookie, calls, origin } = await openPage(t)
  for (const other of ['http://evil.example', 'null', `http://localhost:${port}`, `http://127.0.0.1:${port + 1}`, `https://127.0.0.1:${port}`]) {
    assert.equal((await get('/api/models', { origin: other })).status, 403, other)
    assert.equal((await put('POST', '/api/apps/twosome/act', { do: 'pause' }, { origin: other })).status, 403, other)
  }
  assert.equal((await send(port, 'POST', '/api/apps/twosome/act', { cookie, 'content-type': 'application/json' }, '{"do":"pause"}')).status, 403)
  assert.deepEqual(calls, [])
  assert.equal((await get('/api/models', { origin })).status, 200)
})

test('every answer, refusals included, carries the strict headers', async (t) => {
  const { get, port } = await openPage(t)
  for (const answer of [await get('/'), await get('/page/main.ts'), await get('/api/models'), await get('/nothing'), await send(port, 'GET', '/')]) {
    const policy = String(answer.headers['content-security-policy'])
    assert.match(policy, /default-src 'none'/)
    assert.match(policy, /script-src 'self'/)
    assert.match(policy, /frame-ancestors 'none'/)
    assert.doesNotMatch(policy, /unsafe|\*(?!;)/)
    assert.equal(answer.headers['x-content-type-options'], 'nosniff')
    assert.equal(answer.headers['referrer-policy'], 'no-referrer')
    assert.equal(answer.headers['cache-control'], 'no-store')
    assert.equal(answer.headers['access-control-allow-origin'], undefined)
  }
})

test('stops listening when it\'s closed, also with a page still open', async () => {
  const { studio, calls, listeners } = fakeStudio()
  const page = await servePage(studio)
  const { port, pathname, search } = new URL(page.url)
  const opened = await send(Number(port), 'GET', pathname + search)
  const cookie = opened.headers['set-cookie']![0]!.split(';')[0]!
  const stream = send(Number(port), 'GET', '/api/events', { cookie }).catch(() => null)
  while (listeners.size === 0) await new Promise((resolve) => setImmediate(resolve))
  await page.close()
  await stream
  await assert.rejects(send(Number(port), 'GET', '/'), /ECONNREFUSED/)
  assert.equal(listeners.size, 0)
  // Whoever made this Studio also closes it.
  assert.deepEqual(calls, [])
})

test('says so when the port is taken', async (t) => {
  const { port } = await openPage(t)
  await assert.rejects(servePage(fakeStudio().studio, { port }), new RegExp(`port ${port}`, 'i'))
})
