import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Brief, FormatError, parseAs, Plan, Question } from '../src/index.ts'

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
