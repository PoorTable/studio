import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8')

test('the places that move the window on a Mac are still in the page', () => {
  const style = read('src/preload.cts').match(/insertCSS\(`([^`]+)`/)![1]!
  const page = read('../page/browser/style.css')
  const names = new Set(style.match(/^\s*[.][^{]+/gm)!.flatMap((selectors) => selectors.match(/\.[a-z]+/g)!))
  assert.ok(names.size >= 4)
  for (const name of names) assert.match(page, new RegExp(`\\${name}\\b`), name)
})
