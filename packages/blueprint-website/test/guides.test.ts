import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { guides } from '../src/guides.ts'
import { STARTER } from '../src/starter.ts'

const SOURCES = /^https:\/\/(nextjs\.org\/docs|react\.dev|nodejs\.org\/docs\/latest-v24\.x|www\.sqlite\.org|playwright\.dev\/docs|vitest\.dev)\//

test('there are 15 to 25 short guides, each with a title and an official source', () => {
  assert.ok(guides.length >= 15 && guides.length <= 25, `${guides.length} guides`)
  assert.equal(new Set(guides.map(({ title }) => title)).size, guides.length)
  for (const { id, title, text, source } of guides) {
    assert.ok(title.length > 10 && title.length < 100, id)
    assert.ok(text.length > 300 && text.length <= 1300, `${id} has ${text.length} characters`)
    assert.match(source, SOURCES, id)
    assert.equal(text.split('```').length % 2, 1, `${id} has a piece of code that doesn't end`)
  }
})

test('guides are about the versions that a new project has', () => {
  const { dependencies, devDependencies, engines } = JSON.parse(readFileSync(join(STARTER, 'package.json'), 'utf8'))
  const major = (version: string) => Number(/\d+/.exec(version)![0])
  const used: Record<string, number> = { next: major(dependencies.next), react: major(dependencies.react), playwright: major(devDependencies['@playwright/test']), vitest: major(devDependencies.vitest), node: major(engines.node) }
  for (const { id, library, major } of guides) assert.equal(major, used[library], id)
})

test('guides only name components and helpers that exist', async () => {
  const components = new Set([...readFileSync(join(STARTER, 'src/ui/index.ts'), 'utf8').matchAll(/\w+/g)].map(([word]) => word))
  const database = readFileSync(join(STARTER, 'src/database.ts'), 'utf8')
  for (const { id, text } of guides) {
    for (const [, names = '', from] of text.matchAll(/import (?:type )?\{ (.+?) \} from '@\/(ui|database)'/g)) {
      for (const name of names.split(', ')) assert.ok(from === 'ui' ? components.has(name) : database.includes(`export function ${name}`), `${id}: ${name}`)
    }
  }
})
