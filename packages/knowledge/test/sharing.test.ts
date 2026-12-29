import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Guide, Search } from '@studio/project'
import { open, save, search, store, table } from './fixture.ts'

test('who gets a lesson follows the switches at the time of the search', (t) => {
  const apps = { mine: { ...open }, theirs: { ...open } }
  const { knowledge } = store(t, { apps })
  save(knowledge, table, { app: 'theirs' })
  const found = (changes: Partial<Search> = {}) => knowledge.find(search(changes)).length
  assert.equal(found(), 1)
  apps.theirs.localOnly = true
  assert.equal(found({ cloud: true }), 0)
  assert.equal(found({ cloud: false }), 1)
  apps.theirs = { localOnly: false, shareLessons: false }
  assert.equal(found(), 0)
  assert.equal(found({ cloud: false }), 0)
  assert.equal(found({ app: 'theirs' }), 1)
  delete (apps as Record<string, unknown>).theirs
  assert.equal(found({ cloud: true }), 0)
  assert.equal(found({ cloud: false }), 1)
})

test('lessons written by the user go to all', (t) => {
  const { knowledge } = store(t)
  save(knowledge, table, { app: null })
  assert.equal(knowledge.find(search({ cloud: true })).length, 1)
  assert.equal(knowledge.find(search({ cloud: false })).length, 1)
})

test('the closest lessons keep to the same switches', (t) => {
  const apps = { mine: { ...open }, secret: { localOnly: true, shareLessons: true }, shy: { localOnly: false, shareLessons: false } }
  const { knowledge } = store(t, { apps })
  const of = (app: string | null, word: string) => save(knowledge, { title: `${word}: no such table messages`, text: table.text }, { app }).id
  const secret = of('secret', 'One')
  const shy = of('shy', 'Two')
  const user = of(null, 'Three')
  const gone = of('gone', 'Four')
  const near = (app: string) => knowledge.closest('SqliteError: no such table: messages', app).map((lesson) => lesson.id).sort()
  // An app that isn't local only may be writing its lesson with a cloud model.
  assert.deepEqual(near('mine'), [user])
  assert.deepEqual(near('secret').sort(), [secret, user, gone].sort())
  assert.ok(near('shy').includes(shy))
})

test('questions, brief and look get nothing', (t) => {
  const { knowledge } = store(t)
  save(knowledge)
  for (const job of ['questions', 'brief', 'look'] as const) assert.deepEqual(knowledge.find(search({ job })), [], job)
  for (const job of ['plan', 'tests', 'build'] as const) assert.equal(knowledge.find(search({ job })).length, 1, job)
})

test('another major version of a library is never used, and only searched libraries count', (t) => {
  const guide: Guide = { id: 'tables', ...table, library: 'next', major: 14, source: 'docs' }
  const { knowledge } = store(t, { guides: [guide] })
  save(knowledge, { title: 'Table first', text: table.text }, { libraries: { next: 15, react: 19 } })
  const found = (libraries: Record<string, number>) => knowledge.find(search({ libraries })).map((hint) => hint.kind).sort()
  assert.deepEqual(found({ next: 16 }), [])
  assert.deepEqual(found({ next: 15, react: 18 }), [])
  assert.deepEqual(found({ next: 15 }), ['lesson'])
  assert.deepEqual(found({ next: 14 }), ['guide'])
  assert.deepEqual(found({ playwright: 1 }), ['guide', 'lesson'])
})

test('at most three, within the character limit, the same kind of job first', (t) => {
  const { knowledge } = store(t)
  const ids = ['plan', 'build', 'plan', 'plan', 'plan'].map((job, index) =>
    save(knowledge, { title: `No such table ${index}`, text: table.text }, { job: job as 'plan' | 'build' }).id)
  const hints = knowledge.find(search({ job: 'build' }))
  assert.equal(hints.length, 3)
  assert.equal(hints[0]?.id, ids[1])
  const size = hints[0]!.title.length + hints[0]!.text.length
  assert.equal(knowledge.find(search({ maxCharacters: size })).length, 1)
  assert.equal(knowledge.find(search({ maxCharacters: size - 1 })).length, 0)
  assert.equal(knowledge.find(search({ maxCharacters: size * 2 + 1 })).length, 2)
})

test('words that say nothing are not overlap', (t) => {
  const { knowledge } = store(t)
  save(knowledge, { title: 'The page shows it', text: 'When the user opens the page of the site, it should show that and not this.' })
  assert.deepEqual(knowledge.find(search({ text: 'The page of the site should show this to the user when they open it.' })), [])
  assert.deepEqual(knowledge.find(search({ text: '' })), [])
  assert.deepEqual(knowledge.find(search({ text: '"*) OR (NEAR ^ : -' })), [])
})

test('one telling word is enough only when the words around it are quoted too', (t) => {
  const { knowledge } = store(t)
  save(knowledge, { title: 'Table first', text: 'Otherwise it stops with no such table.' })
  save(knowledge, { title: 'Table of contents', text: 'Put it at the top.' })
  assert.deepEqual(knowledge.find(search({ text: 'no such table: orders' })).map((hint) => hint.title), ['Table first'])
  assert.deepEqual(knowledge.find(search({ text: 'A table for two' })), [])
})
