import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appOf, isAllowed, type Caller } from '../src/calls.ts'

const PAGE = 'http://127.0.0.1:4280'
const caller: Caller = { url: `${PAGE}/#/apps/about-cat`, isWindow: true, isMainFrame: true }

test('only Studio\'s own page in Studio\'s own window may call', () => {
  assert.ok(isAllowed(caller, PAGE))
  for (const [why, other, page] of [
    ['a generated site in a frame', { ...caller, url: 'http://localhost:20001/', isMainFrame: false }, PAGE],
    ['a frame with Studio\'s address', { ...caller, isMainFrame: false }, PAGE],
    ['another window', { ...caller, isWindow: false }, PAGE],
    ['another address', { ...caller, url: 'http://127.0.0.1:4281/' }, PAGE],
    ['an address that only looks the same', { ...caller, url: 'http://127.0.0.1:4280.example.com/' }, PAGE],
    ['a frame that is gone', { ...caller, url: null }, PAGE],
    ['before the page is there', { ...caller, url: 'null' }, null],
  ] as const) assert.ok(!isAllowed(other, page), why)
})

test('a call names one app that Studio knows, and nothing else', () => {
  const apps = [{ id: 'about-cat', name: 'Cat', folder: '/apps/about-cat', site: null }]
  assert.equal(appOf(['about-cat'], apps), apps[0])
  for (const given of [[], ['other'], ['about-cat', 'more'], ['../about-cat'], ['/apps/about-cat'], [{ id: 'about-cat' }], [['about-cat']], [null], ['']]) assert.equal(appOf(given, apps), null, JSON.stringify(given))
})
