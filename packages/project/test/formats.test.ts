import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { z } from 'zod'
import { Architecture, Brief, FormatError, parseAs, Plan, Question, readAs, toQuotedYaml, writeYaml } from '../src/index.ts'

const brief = (requirements: string) => `
name: null
idea: a page for my bakery
summary: One page with opening hours.
audience: People nearby
pages: [{ path: /, name: Home, purpose: Hours and address }]
requirements: ${requirements}
`

test('reads a brief and fills in empty lists', () => {
  const read = parseAs(Brief, brief('[{ id: R1, title: Hours, text: Show the hours, criteria: [{ id: R1.1, text: The page shows the hours, test: browser }] }]'))
  assert.equal(read.requirements[0]!.criteria[0]!.id, 'R1.1')
  assert.deepEqual([read.data, read.assumptions, read.outOfScope], [[], [], []])
})

test('says every problem and where it is', () => {
  const wrong = brief('[{ id: R1, title: "", text: x, criteria: [{ id: R2.1, text: y, test: browser }, { id: R2.1, text: z, test: maybe }] }]')
  assert.throws(() => parseAs(Brief, wrong), (error: FormatError) => {
    assert.ok(error.problems.some((each) => each.startsWith('requirements.0.title:')), error.message)
    assert.ok(error.problems.some((each) => each.startsWith('requirements.0.criteria.1.test:')), error.message)
    return true
  })
  assert.throws(() => parseAs(Brief, wrong.replace('title: ""', 'title: a').replace('maybe', 'browser')), /R2\.1 is listed under R1\.[^]*R2\.1 is used twice\./)
})

test('a plan names earlier tasks only', () => {
  const task = (id: string, dependsOn: string) => `{ id: ${id}, title: a, module: habits, criteria: [R1.1], details: b, dependsOn: ${dependsOn} }`
  assert.equal(parseAs(Plan, `tasks: [${task('T1', '[]')}, ${task('T2', '[T1]')}]`).tasks.length, 2)
  assert.throws(() => parseAs(Plan, `tasks: [${task('T1', '[T2]')}, ${task('T2', '[]')}]`), /T1 depends on T2/)
})

test('text that is no YAML is a format error, not a crash', () => {
  assert.throws(() => parseAs(Question, 'done: ['), FormatError)
  assert.throws(() => parseAs(Question, '&a [*a, *a]'), FormatError)
  assert.deepEqual(parseAs(Question, 'done: true'), { done: true })
})

test('what Studio writes it can read again, also when a value is used twice', async (t) => {
  const file = join(tempFolder(t), 'architecture.yaml')
  const uses = ['habits']
  const written = { modules: [{ name: 'habits', purpose: 'a', uses: [] }, { name: 'today', purpose: 'b', uses }, { name: 'week', purpose: 'c', uses }] }
  await writeYaml(file, written)
  assert.deepEqual(await readAs(Architecture, file), written)
})

// Three times in a row, a real model wrote a text like this one without quotes.
test('a text with a colon in it is refused with the way to fix it', () => {
  const text = 'Hours are shown as "Day: Start-End"'
  assert.throws(() => parseAs(z.object({ text: z.string() }), `text: ${text}\n`), /A text with a colon in it needs double quotes around all of it, and \\" for each double quote inside\./)
  assert.deepEqual(parseAs(z.object({ text: z.string() }), toQuotedYaml({ text })), { text })
  assert.equal(toQuotedYaml({ text }), 'text: "Hours are shown as \\"Day: Start-End\\""\n')
})
