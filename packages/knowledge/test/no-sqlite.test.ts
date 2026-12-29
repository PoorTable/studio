import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'

const script = `
  import { openKnowledge } from ${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)}
  const knowledge = openKnowledge({ folder: process.argv[1], guides: [], switches: () => undefined })
  knowledge.save({ title: 'No such table', text: 'Create the messages table first.' }, { app: null, job: 'build', check: null, model: null, libraries: {} }, [])
  const hints = knowledge.find({ app: 'a', job: 'build', text: 'no such table', libraries: {}, cloud: false, maxCharacters: 999 })
  console.log(JSON.stringify({ hints: hints.length, listed: knowledge.list().length, problem: knowledge.problem() }))
`

const run = (folder: string, flags: string[]) => {
  const child = spawnSync(process.execPath, [...flags, '--input-type=module', '-e', script, folder], { encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  return { ...JSON.parse(child.stdout), stderr: child.stderr }
}

test('the user sees no warning about SQLite', (t) => {
  const { hints, problem, stderr } = run(tempFolder(t), [])
  assert.deepEqual([hints, problem], [1, null])
  assert.doesNotMatch(stderr, /SQLite/i)
})

test('without SQLite a search finds nothing and says so', (t) => {
  const { hints, listed, problem } = run(tempFolder(t), ['--no-experimental-sqlite'])
  assert.deepEqual([hints, listed], [0, 1])
  assert.match(problem, /SQLite/)
})
