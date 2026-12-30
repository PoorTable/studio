import assert from 'node:assert/strict'
import { mkdirSync, realpathSync, symlinkSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { pathOutside } from '../src/index.ts'

test("Studio's own programs never come from the project they work on", (t: TestContext) => {
  const root = realpathSync(tempFolder(t))
  const project = join(root, 'app')
  const planted = join(project, 'node_modules/.bin')
  const [tools, link, twin] = ['tools', 'link', 'app-two'].map((name) => join(root, name)) as [string, string, string]
  for (const folder of [planted, tools, twin]) mkdirSync(folder, { recursive: true })
  symlinkSync(planted, link)
  const path = [planted, tools, '', '.', 'node_modules/.bin', link, project, join(root, 'gone'), twin, '/usr/bin'].join(delimiter)
  assert.equal(pathOutside(project, path), [tools, twin, '/usr/bin'].join(delimiter))
  assert.equal(pathOutside(join(root, 'link'), path), pathOutside(planted, path))
})
