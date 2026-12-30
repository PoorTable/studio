import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromPage, fromSite, mayFrame, staysInPage } from '../src/addresses.ts'

const PAGE = 'http://127.0.0.1:4280'

test('Studio\'s page may only go to itself', () => {
  assert.ok(staysInPage(`${PAGE}/`, PAGE))
  assert.ok(staysInPage(`${PAGE}/#/models`, PAGE))
  for (const url of ['http://127.0.0.1:4281/', 'http://localhost:4280/', `${PAGE}/evidence/a/T1/x.png`, 'https://example.com/', 'file:///etc/passwd', 'data:text/html,x', 'studio-report://app/a/index.html', 'nonsense', '']) {
    assert.ok(!staysInPage(url, PAGE), url)
  }
})

test('a frame in the page may only show websites on this computer', () => {
  for (const url of ['http://localhost:20001/', 'about:blank', 'about:srcdoc']) assert.ok(mayFrame(url, null), url)
  for (const url of [`${PAGE}/`, 'https://example.com/', 'file:///etc/passwd', 'studio-app://status/', 'http://localhost.example.com:20001/', 'http://localhost/']) assert.ok(!mayFrame(url, null), url)
})

test('a site in a frame can only go on within itself', () => {
  const from = 'http://localhost:20001/week'
  assert.ok(mayFrame('http://localhost:20001/', from))
  for (const url of ['http://localhost:20002/', 'http://localhost:3000/delete?data=1', `${PAGE}/`, 'https://example.com/']) assert.ok(!mayFrame(url, from), url)
  assert.ok(!mayFrame('http://localhost:20001/', ''))
})

test('what the page may open in a window of its own, or in the user\'s browser', () => {
  assert.deepEqual(fromPage('http://localhost:20001/', PAGE), { open: 'site', port: 20001 })
  assert.deepEqual(fromPage(`${PAGE}/evidence/about-cat/T1/a%20b.png`, PAGE), { open: 'proof', app: 'about-cat', file: ['T1', 'a b.png'] })
  assert.deepEqual(fromPage('https://platform.openai.com/keys', PAGE), { open: 'browser', url: 'https://platform.openai.com/keys' })
  for (const url of [`${PAGE}/`, `${PAGE}/api/models`, `${PAGE}/evidence/a/T1`, `${PAGE}/evidence/a/T1/%2e%2e%2fx`, `${PAGE}/evidence/A.app/T1/x.png`, 'http://127.0.0.1:20001/', 'http://localhost/', 'file:///Applications', 'x-apple.systempreferences:', 'javascript:alert(1)', 'mailto:a@example.com', 'smb://host/share', 'https://user:secret@example.com/', `${PAGE}/evidence/a/T1/%ff`]) {
    assert.equal(fromPage(url, PAGE), null, url)
  }
})

test('a generated site keeps its own address, and reaches other websites only through the user\'s browser', () => {
  const site = 'http://localhost:20001'
  assert.deepEqual(fromSite(`${site}/about?x=1#y`, site), { open: 'here', url: `${site}/about?x=1#y` })
  assert.deepEqual(fromSite('https://example.com/a', site), { open: 'browser', url: 'https://example.com/a' })
  assert.deepEqual(fromSite('mailto:ana@example.com?subject=Hi', site), { open: 'browser', url: 'mailto:ana@example.com' })
  for (const url of [
    'http://localhost:20002/', `${PAGE}/`, 'http://127.0.0.1:20001/', 'http://[::1]:4280/', 'http://[::ffff:127.0.0.1]:4280/', 'http://0.0.0.0:4280/', 'http://2130706433:4280/', 'http://foo.localhost:4280/', 'http://localhost.:4280/',
    'file:///etc/passwd', 'tel:123', 'vscode://file/x', 'studio-app://status/again', 'studio-report://app/a/index.html', 'data:text/html,x', 'https://u:p@example.com/',
  ]) assert.equal(fromSite(url, site), null, url)
})
