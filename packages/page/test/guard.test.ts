import assert from 'node:assert/strict'
import { test } from 'node:test'
import { servePage } from '../src/index.ts'
import { cookieIn, fakeStudio, openPage, secretIn, send } from './fixture.ts'

test('the address works once, and gives the browser a strict cookie and the page a secret', async (t) => {
  const { address, opened, cookie, secret, visit } = await openPage(t)
  const key = address.searchParams.get('key')!
  assert.equal(address.hostname, '127.0.0.1')
  assert.equal(opened.status, 200)
  assert.match(opened.headers['set-cookie']![0]!, /; HttpOnly; SameSite=Strict(;|$)/)
  for (const each of [key, secret, cookie.split('=')[1]!]) assert.ok(each.length >= 32)
  assert.equal(new Set([key, secret, cookie.split('=')[1]]).size, 3)
  assert.doesNotMatch(opened.text, new RegExp(key))

  const again = await visit(address)
  assert.equal(again.status, 403)
  assert.equal(again.headers['set-cookie'], undefined)
  assert.match(again.text, /works only once/)

  // From the history of the same browser it leads to the page, but it never gives the secret away again.
  const known = await visit(address, { cookie })
  assert.deepEqual([known.status, known.headers.location, secretIn(known)], [303, '/', ''])
})

test('after each use there is a new address, which lets a locked-out user back in', async (t) => {
  const { page, address, port, cookie, secret, newAddresses, visit, own } = await openPage(t)
  const next = page.url
  assert.notEqual(next, address.href)
  assert.deepEqual(newAddresses, [next])

  // Another website on this computer can overwrite the cookie.
  assert.equal((await send(port, 'GET', '/api/models', { ...own, cookie: `${cookie.split('=')[0]}=overwritten` })).status, 403)
  const back = await visit(next, { cookie: `${cookie.split('=')[0]}=overwritten` })
  assert.equal(back.status, 200)
  // The same as before, so other open tabs go on as well.
  assert.deepEqual([cookieIn(back), secretIn(back)], [cookie, secret])
  assert.equal(newAddresses.length, 2)
  assert.equal((await visit(next)).status, 403)
  assert.equal((await visit(page.url, { cookie })).status, 200)
})

test('refuses everything without the cookie', async (t) => {
  const { port, own, origin, cookie, calls } = await openPage(t)
  const [name] = cookie.split('=')
  for (const path of ['/', '/page/main.ts', '/page/style.css', '/api/events', '/api/models', '/api/lessons', '/evidence/twosome/T1/a.png', '/?key=', '/?key=wrong', '/nothing']) {
    for (const other of [undefined, `${name}=wrong`, `other=${cookie.split('=')[1]}`]) {
      assert.equal((await send(port, 'GET', path, { ...own, cookie: other })).status, 403, path)
    }
  }
  const refused = await send(port, 'POST', '/api/apps/twosome/act', { ...own, cookie: undefined, origin, 'content-type': 'application/json' }, '{"do":"pause"}')
  assert.equal(refused.status, 403)
  assert.deepEqual(calls, [])
})

test('the cookie alone neither reads state nor acts, because every program on this computer can come by it', async (t) => {
  const { get, put, calls } = await openPage(t)
  for (const secret of [undefined, '', 'wrong']) {
    for (const path of ['/api/events', '/api/events?app=twosome', '/api/models', '/api/lessons', '/api/nothing']) {
      assert.equal((await get(path, { 'studio-secret': secret })).status, 403, path)
    }
    assert.equal((await put('POST', '/api/apps/twosome/act', { do: 'pause' }, { 'studio-secret': secret })).status, 403)
    assert.equal((await put('POST', '/api/apps', { idea: 'x' }, { 'studio-secret': secret })).status, 403)
    assert.equal((await put('DELETE', '/api/lessons/1', undefined, { 'studio-secret': secret })).status, 403)
  }
  assert.deepEqual(calls, [])
  // The page can't add it to the address someone types, or to its own scripts.
  for (const path of ['/', '/page/main.ts']) assert.equal((await get(path, { 'studio-secret': undefined })).status, 200, path)
})

test('answers only its own page, by what the browser says about where a request comes from', async (t) => {
  const { get, put, calls, page, port } = await openPage(t)
  const evidence = '/evidence/twosome/T1/a.png'
  for (const site of ['same-site', 'cross-site', 'nonsense', 'same-origin, cross-site']) {
    for (const path of ['/', '/page/main.ts', '/api/models', '/api/events', evidence]) {
      assert.equal((await get(path, { 'sec-fetch-site': site })).status, 403, `${site} ${path}`)
    }
    assert.equal((await put('POST', '/api/apps/twosome/act', { do: 'pause' }, { 'sec-fetch-site': site })).status, 403, site)
  }
  // `none` is an address that someone typed or kept.
  assert.equal((await get('/', { 'sec-fetch-site': 'none' })).status, 200)
  for (const path of ['/api/models', evidence, '/page/main.ts']) assert.equal((await get(path, { 'sec-fetch-site': 'none' })).status, 403, path)
  assert.equal((await put('POST', '/api/apps/twosome/act', { do: 'pause' }, { 'sec-fetch-site': 'none' })).status, 403)
  // A picture can't carry the secret, so there it has to be said. This one isn't there, but got past the guard.
  assert.equal((await get(evidence, { 'studio-secret': undefined, 'sec-fetch-site': undefined })).status, 403)
  assert.equal((await get(evidence, { 'studio-secret': undefined })).status, 404)
  assert.deepEqual(calls, [])

  // The first visit can come from anywhere, such as a terminal in a browser.
  for (const site of ['cross-site', 'same-site', 'none', undefined]) {
    const { pathname, search } = new URL(page.url)
    assert.equal((await send(port, 'GET', pathname + search, { 'sec-fetch-site': site })).status, 200, site)
  }
})

test('the cookie is renewed with every use', async (t) => {
  const { get, put, cookie } = await openPage(t)
  for (const answer of [await get('/'), await get('/api/models'), await put('POST', '/api/apps/twosome/act', { do: 'pause' })]) {
    assert.equal(cookieIn(answer), cookie)
    assert.match(answer.headers['set-cookie']![0]!, /; Max-Age=\d{6,}; HttpOnly; SameSite=Strict$/)
  }
  assert.equal((await get('/api/models', { 'studio-secret': 'wrong' })).headers['set-cookie'], undefined)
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
  assert.equal((await send(Number(unopened.port), 'GET', unopened.pathname + unopened.search)).status, 200)
  assert.notEqual(address.search, unopened.search)
})

test('refuses other websites, and changes that don\'t say where they come from', async (t) => {
  const { get, put, port, own, calls, origin } = await openPage(t)
  for (const other of ['http://evil.example', 'null', `http://localhost:${port}`, `http://127.0.0.1:${port + 1}`, `https://127.0.0.1:${port}`]) {
    assert.equal((await get('/api/models', { origin: other })).status, 403, other)
    assert.equal((await put('POST', '/api/apps/twosome/act', { do: 'pause' }, { origin: other })).status, 403, other)
  }
  assert.equal((await send(port, 'POST', '/api/apps/twosome/act', { ...own, 'content-type': 'application/json' }, '{"do":"pause"}')).status, 403)
  assert.deepEqual(calls, [])
  assert.equal((await get('/api/models', { origin })).status, 200)
})

test('every answer, refusals included, carries the strict headers', async (t) => {
  const { get, port, opened } = await openPage(t)
  for (const answer of [opened, await get('/'), await get('/page/main.ts'), await get('/api/models'), await get('/nothing'), await send(port, 'GET', '/')]) {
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
  const stream = send(Number(port), 'GET', '/api/events', { 'cookie': cookieIn(opened), 'studio-secret': secretIn(opened) }).catch(() => null)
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
