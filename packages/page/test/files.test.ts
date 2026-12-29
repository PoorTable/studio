import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openPage } from './fixture.ts'

test('serves the page without inline scripts or styles, and nothing from elsewhere', async (t) => {
  const { get } = await openPage(t)
  const page = await get('/')
  assert.equal(page.headers['content-type'], 'text/html; charset=utf-8')
  for (const [script] of page.text.matchAll(/<script[^>]*>[^]*?<\/script>/g)) assert.match(script, /src="\/page\/[^"]+"[^>]*><\/script>/)
  assert.doesNotMatch(page.text, /<style|style=|\son\w+=|https?:/)
})

test('the first visit only keeps the secret and goes on, without inline scripts either', async (t) => {
  const { opened, get } = await openPage(t)
  assert.equal(opened.headers['content-type'], 'text/html; charset=utf-8')
  assert.doesNotMatch(opened.text, /<style|style=|\son\w+=|https?:/)
  const [, script] = /<script type="module" src="([^"]+)"><\/script>/.exec(opened.text)!
  assert.equal((await get(script!)).status, 200)
})

test('serves its own scripts as JavaScript, and every script and font they ask for', async (t) => {
  const { get } = await openPage(t)
  const seen = new Set<string>()
  const follow = async (path: string) => {
    if (seen.has(path)) return
    seen.add(path)
    const file = await get(path)
    assert.equal(file.status, 200, path)
    if (path.endsWith('.css')) {
      assert.equal(file.headers['content-type'], 'text/css; charset=utf-8')
      for (const [, other] of file.text.matchAll(/url\("?([^")]+)"?\)/g)) await follow(new URL(other!, `http://page${path}`).pathname)
    }
    if (!/\.(ts|js)$/.test(path)) return
    assert.equal(file.headers['content-type'], 'text/javascript; charset=utf-8')
    assert.doesNotMatch(file.text, /^\s*(interface|import type|export type)\b/m, path)
    for (const [, other] of file.text.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)) {
      assert.match(other!, /^[./]/, `${path} asks for ${other}`)
      await follow(new URL(other!, `http://page${path}`).pathname)
    }
  }
  const page = await get('/')
  for (const [, path] of page.text.matchAll(/(?:src|href)="([^"]+)"/g)) await follow(path!)
  assert.ok([...seen].some((path) => path.endsWith('.woff2')))
  assert.ok(seen.has('/page/main.ts') && seen.has('/vendor/preact.js') && seen.has('/vendor/proof.js'))
})

test('path tricks find nothing', async (t) => {
  const { get } = await openPage(t)
  for (const path of [
    '/page/../package.json', '/page/..%2fpackage.json', '/page/%2e%2e/package.json', '/page/..%5cpackage.json', '/page//main.ts', '/page/main.ts/', '/page/main.ts%00.css',
    '/page/', '/page', '/vendor/../../package.json', '/vendor/preact/package.json', '//etc/passwd', '/%2fetc/passwd', '/page/tsconfig.json', '/src/index.ts', '/page/%', 'http://127.0.0.1/page/main.ts/..',
  ]) {
    const answer = await get(path)
    assert.ok(answer.status === 404 || answer.status === 400, `${path} gave ${answer.status}`)
    assert.doesNotMatch(answer.text, /@studio|root:/)
  }
})
