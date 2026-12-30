import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { isInside, nodePaths } from '../src/paths.ts'
import { tempFolder } from './helpers.ts'

test('a folder holds itself and what is in it, not one whose name only starts the same', () => {
  const inside = (path: string, ...folders: string[]) => isInside(path, folders)
  assert.deepEqual([inside('/a/b', '/a/b'), inside('/a/b/c', '/x', '/a/b'), inside('/a', '/')], [true, true, true])
  assert.deepEqual([inside('/a/bc', '/a/b'), inside('/a', '/a/b'), inside('/a')], [false, false, false])
})

test("opens Node's own folders, not the ones next to them", (t) => {
  const home = tempFolder(t)
  const node = join(home, '.local', 'bin', 'node') // Next to it is ~/.local/share, with other programs' sign-ins.
  assert.deepEqual(nodePaths(node, home), [join(home, '.local', 'bin')])
  mkdirSync(join(home, '.local', 'lib', 'node_modules'), { recursive: true })
  assert.deepEqual(nodePaths(node, home), [join(home, '.local', 'bin'), join(home, '.local', 'lib', 'node_modules')])
})

test('opens only the program when its folder holds the home folder', () => {
  assert.deepEqual(nodePaths('/Users/a/node', '/Users/a'), ['/Users/a/node'])
  assert.deepEqual(nodePaths('/Users/node', '/Users/a'), ['/Users/node'])
})
