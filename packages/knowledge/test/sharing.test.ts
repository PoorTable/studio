import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Guide, Search } from '@studio/project'
import { open, save, search, store, table, writeLesson } from './fixture.ts'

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
})

test('when its app is gone, a lesson goes where the last known switches allow', (t) => {
  const apps: Record<string, typeof open> = { open: { ...open }, local: { ...open }, shy: { ...open } }
  const { knowledge, folder } = store(t, { apps })
  const of = (app: string) => save(knowledge, { title: `${app}: no such table messages`, text: table.text }, { app }).id
  const [shared, local, shy] = [of('open'), of('local'), of('shy')]
  assert.match(readFileSync(join(folder, 'lessons', `${local}.md`), 'utf8'), /\nlocalOnly: false\nshareLessons: true\n/)
  // The switches change after the lessons were written, and the files follow.
  apps.local!.localOnly = true
  apps.shy!.shareLessons = false
  knowledge.list()
  assert.match(readFileSync(join(folder, 'lessons', `${local}.md`), 'utf8'), /localOnly: true/)
  for (const app of Object.keys(apps)) delete apps[app]
  const found = (cloud: boolean) => knowledge.find(search({ cloud })).map((hint) => hint.id).sort()
  assert.deepEqual(found(true), [shared])
  assert.deepEqual(found(false), [shared, local].sort())
  assert.ok(!found(false).includes(shy))
})

test('a lesson of a gone app whose switches were never known goes nowhere', (t) => {
  const { knowledge, folder } = store(t)
  save(knowledge, table, { app: 'gone' })
  writeLesson(folder, 'half', 'title: No such table messages\napp: gone\nlocalOnly: false', table.text)
  for (const cloud of [true, false]) assert.deepEqual(knowledge.find(search({ cloud, app: 'gone' })), [])
  assert.equal(knowledge.list().length, 2)
})

test('a lesson without a valid app is skipped and listed with the reason', (t) => {
  const { knowledge, folder } = store(t)
  mkdirSync(join(folder, 'lessons'))
  for (const [name, app] of [['missing', ''], ['empty', 'app:\n'], ['blank', "app: ''\n"], ['number', 'app: 7\n']]) {
    writeFileSync(join(folder, 'lessons', `${name}.md`), `---\ntitle: No such table messages\n${app}---\n${table.text}\n`)
  }
  assert.deepEqual(knowledge.find(search()), [])
  assert.deepEqual(knowledge.list(), [])
  for (const name of ['missing', 'empty', 'blank', 'number']) assert.match(knowledge.problem()!, new RegExp(`${name}\\.md \\(.*app`))
})

test('writing the switches keeps what someone wrote in the file', (t) => {
  const apps = { theirs: { localOnly: true, shareLessons: true } }
  const { knowledge, folder } = store(t, { apps })
  const file = writeLesson(folder, 'mine', '# my note\ntitle: No such table messages\napp: theirs', table.text)
  knowledge.list()
  const written = readFileSync(file, 'utf8')
  assert.match(written, /# my note/)
  assert.match(written, /localOnly: true/)
  assert.ok(written.endsWith(`---\n${table.text}\n`))
})

test('a hint says whether its title may be seen by a cloud model', (t) => {
  const apps = { mine: { ...open }, secret: { localOnly: true, shareLessons: true } }
  const guide: Guide = { id: 'guide', ...table, library: 'next', major: 16, source: 'docs' }
  const { knowledge } = store(t, { apps, guides: [guide] })
  save(knowledge, table, { app: 'secret' })
  save(knowledge, table, { app: null })
  const leaves = knowledge.find(search({ cloud: false })).map((hint) => [hint.kind, hint.mayLeave]).sort()
  assert.deepEqual(leaves, [['guide', true], ['lesson', false], ['lesson', true]])
})

test('the closest lessons keep to the same switches', (t) => {
  const apps = { mine: { ...open }, secret: { localOnly: true, shareLessons: true }, shy: { localOnly: false, shareLessons: false } }
  const { knowledge } = store(t, { apps })
  const of = (app: string | null, word: string) => save(knowledge, { title: `${word}: no such table messages`, text: table.text }, { app }).id
  const secret = of('secret', 'One')
  const shy = of('shy', 'Two')
  const user = of(null, 'Three')
  of('gone', 'Four')
  const near = (app: string) => knowledge.closest('SqliteError: no such table: messages', app).map((lesson) => lesson.id).sort()
  // An app that isn't local only may be writing its lesson with a cloud model.
  assert.deepEqual(near('mine'), [user])
  assert.deepEqual(near('secret'), [secret, user].sort())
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
