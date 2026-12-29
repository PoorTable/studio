import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { z } from 'zod'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { FormatError, parseAs, readAs } from '../src/index.ts'

const problemsOf = (text: string): string[] => {
  try {
    parseAs(z.unknown(), text)
  } catch (error) {
    assert.ok(error instanceof FormatError, String(error))
    return error.problems
  }
  return []
}

/** Milliseconds of work, which other programs on a busy computer hardly change. */
function workOf(run: () => void): number {
  const before = process.cpuUsage()
  run()
  const { user, system } = process.cpuUsage(before)
  return (user + system) / 1000
}

test('a file with very many keys is read in time that grows with its size', () => {
  const keys = Array.from({ length: 40_000 }, (_, index) => `"k${index}":1`)
  const work = workOf(() => assert.equal(Object.keys(parseAs(z.record(z.string(), z.number()), `{${keys.join()}}`)).length, 40_000))
  assert.ok(work < 3000, `${work} ms`)
})

test('a file with very many repeated keys or tags is refused as quickly', () => {
  const work = workOf(() => {
    assert.equal(problemsOf(`{${'a: 1,'.repeat(40_000)}}`).length, 21)
    assert.equal(problemsOf('- !x 1\n'.repeat(40_000)).length, 21)
  })
  assert.ok(work < 3000, `${work} ms`)
})

test('a key that is used twice is a problem, wherever it stands', () => {
  assert.match(problemsOf('a: 1\nb: 2\na: 3').join(), /^"a" is used twice in line 3\.$/)
  assert.match(problemsOf('list:\n  - { x: 1, "x": 2 }').join(), /^"x" is used twice in line 2\.$/)
  assert.deepEqual(problemsOf('list:\n  - { x: 1 }\n  - { x: 2 }'), [])
})

test('a file that is too large is refused before it is read', async (t: TestContext) => {
  assert.match(problemsOf('x'.repeat(1024 * 1024 + 1)).join(), /larger than 1 MB/)
  const file = join(tempFolder(t), 'big.yaml')
  writeFileSync(file, 'x'.repeat(1024 * 1024 + 1))
  await assert.rejects(readAs(z.unknown(), file), /larger than 1 MB/)
})

test('only plain data can come out, and nothing reaches the terminal', (t: TestContext) => {
  const warned = t.mock.method(process, 'emitWarning', () => {})
  for (const text of ['a: !!binary aGk=', 'a: !own 1', 'a: !<\u001b[2J> true', '%YAML 1.1\n---\na: !!set {b, c}', '%YAML 1.1\n---\na: 2001-01-01', 'a: &x 1\nb: *x', 'a: 1\n---\nb: 2']) {
    const problems = problemsOf(text)
    assert.ok(problems.length > 0, text)
    assert.doesNotMatch(problems.join(), /[^\P{Cc}\n]/u)
  }
  assert.equal(warned.mock.callCount(), 0)
})

test('text from the file cannot draw on a terminal through a problem', () => {
  assert.throws(() => parseAs(z.strictObject({}), '"\\e[2Jx": 1'), (error: FormatError) => {
    assert.match(error.message, /\[2Jx/)
    return !/[^\P{Cc}\n]/u.test(error.message)
  })
})

test('a file full of mistakes names only the first ones', () => {
  assert.ok(problemsOf('a: 1: 2\n'.repeat(5000)).length <= 21)
  assert.match(problemsOf('a: 1: 2\n'.repeat(5000)).at(-1)!, /^And \d+ more\.$/)
})
