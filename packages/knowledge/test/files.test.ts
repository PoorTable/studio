import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { save, search, store, table, writeLesson } from './fixture.ts'

const ids = (hints: { id: string }[]) => hints.map((hint) => hint.id)

test('a saved lesson is a readable file and is found again', (t) => {
  const { knowledge, folder } = store(t)
  const lesson = save(knowledge, table, { app: null, libraries: { next: 16 }, check: 'acceptance', model: 'claude' })
  const file = readFileSync(join(folder, 'lessons', `${lesson.id}.md`), 'utf8')
  assert.match(file, /^---\ntitle: Create the table before the first query\n/)
  assert.match(file, /\napp: everyone\n/)
  assert.match(file, /next: 16/)
  assert.match(file, /\n---\nRun CREATE TABLE/)
  assert.deepEqual(knowledge.find(search()), [{ id: lesson.id, kind: 'lesson', ...table, mayLeave: true }])
  assert.deepEqual(knowledge.list(), [lesson])
  assert.equal(knowledge.problem(), null)
})

test('files added, changed and deleted by hand are what the next search uses', (t) => {
  const { knowledge, folder } = store(t)
  assert.deepEqual(knowledge.find(search()), [])
  const file = writeLesson(folder, 'My own note', 'title: No such table', 'Create the messages table when the database is opened.')
  assert.deepEqual(ids(knowledge.find(search())), ['My own note'])
  writeFileSync(file, '---\ntitle: Name icon buttons\napp: everyone\n---\nAdd aria-label.\n')
  assert.deepEqual(knowledge.find(search()), [])
  assert.equal(knowledge.list()[0]?.title, 'Name icon buttons')
  rmSync(file)
  assert.deepEqual(knowledge.list(), [])
})

test('a file that cannot be read is skipped and named', (t) => {
  const { knowledge, folder } = store(t)
  const lesson = save(knowledge)
  writeLesson(folder, 'broken', 'title: [', 'no such table')
  writeLesson(folder, 'typo', 'title: No such table\naap: shop', 'no such table')
  writeFileSync(join(folder, 'lessons', 'headless.md'), 'no such table messages')
  mkdirSync(join(folder, 'lessons', 'folder.md'))
  writeFileSync(join(folder, 'lessons', 'huge.md'), `---\ntitle: a\n---\n${'table '.repeat(20000)}`)
  assert.deepEqual(ids(knowledge.find(search())), [lesson.id])
  for (const name of ['broken.md', 'typo.md', 'headless.md', 'folder.md', 'huge.md']) assert.ok(knowledge.problem()?.includes(name), name)
})

test('links are never followed', (t) => {
  const { knowledge, folder } = store(t)
  const outside = tempFolder(t)
  const secret = writeLesson(outside, 'secret', 'title: No such table', 'Create the table first.')
  mkdirSync(join(folder, 'lessons'), { recursive: true })
  symlinkSync(secret, join(folder, 'lessons', 'linked.md'))
  assert.deepEqual(knowledge.find(search()), [])
  assert.deepEqual(knowledge.list(), [])
  assert.match(knowledge.problem()!, /linked\.md/)
  knowledge.edit('linked', table)
  knowledge.remove('linked')
  assert.match(readFileSync(secret, 'utf8'), /Create the table first/)
})

test('a lessons folder that is a link is left alone', (t) => {
  const { knowledge, folder } = store(t)
  const outside = tempFolder(t)
  writeLesson(outside, 'theirs', 'title: No such table', 'Create the table first.')
  symlinkSync(join(outside, 'lessons'), join(folder, 'lessons'))
  assert.deepEqual(knowledge.find(search()), [])
  assert.match(knowledge.problem()!, /lessons/)
  assert.ok('refused' in knowledge.save(table, { app: null, job: 'build', check: null, model: null, libraries: {} }, []))
  assert.deepEqual(readdirSync(join(outside, 'lessons')), ['theirs.md'])
})

test('an id never leads out of the lessons folder', (t) => {
  const { knowledge, folder } = store(t)
  writeFileSync(join(folder, 'outside.md'), 'keep me')
  for (const id of ['../outside', '..', '/etc/hosts', 'a/b', '', '.hidden']) {
    knowledge.remove(id)
    assert.ok('refused' in knowledge.edit(id, table), id)
  }
  assert.equal(readFileSync(join(folder, 'outside.md'), 'utf8'), 'keep me')
})

test('lessons can be edited and removed', (t) => {
  const { knowledge, folder } = store(t)
  const lesson = save(knowledge, table, { libraries: { next: 16 } })
  const result = knowledge.edit(lesson.id, { title: 'Make the table first', text: 'No such table means it was never created.' })
  assert.ok('saved' in result)
  assert.deepEqual(knowledge.list(), [{ ...lesson, title: 'Make the table first', text: 'No such table means it was never created.' }])
  knowledge.remove(lesson.id)
  assert.deepEqual(knowledge.list(), [])
  assert.ok(!existsSync(join(folder, 'lessons', `${lesson.id}.md`)))
})

test('counters count, and a rebuilt index keeps them', (t) => {
  const { knowledge, folder } = store(t)
  const lesson = save(knowledge)
  knowledge.used([lesson.id, 'a-guide', '../x'], true)
  knowledge.used([lesson.id], false)
  rmSync(join(folder, 'index.db'), { force: true })
  const again = store(t, { folder }).knowledge
  assert.deepEqual(ids(again.find(search())), [lesson.id])
  assert.equal(again.list()[0]?.given, 2)
  assert.equal(again.list()[0]?.passed, 1)
  assert.doesNotMatch(readFileSync(join(folder, 'lessons', `${lesson.id}.md`), 'utf8'), /given|passed:/)
})

test('a damaged index is thrown away and built again from the files', (t) => {
  const { knowledge, folder } = store(t)
  const lesson = save(knowledge)
  assert.equal(knowledge.find(search()).length, 1)
  const index = join(folder, 'index.db')
  writeFileSync(index, 'this is not a database, not at all, however long it gets '.repeat(20))
  assert.deepEqual(ids(knowledge.find(search())), [lesson.id])
  assert.equal(knowledge.problem(), null)
  assert.match(readFileSync(index, 'latin1'), /^SQLite format 3/)
  assert.equal(knowledge.list().length, 1)
})

test('a link in place of the index is removed, not followed', (t) => {
  const { knowledge, folder } = store(t)
  const outside = join(tempFolder(t), 'keep')
  writeFileSync(outside, 'keep me')
  symlinkSync(outside, join(folder, 'index.db'))
  const lesson = save(knowledge)
  assert.deepEqual(ids(knowledge.find(search())), [lesson.id])
  assert.equal(readFileSync(outside, 'utf8'), 'keep me')
})

test('a folder in place of the index gives nothing and says so', (t) => {
  const { knowledge, folder } = store(t)
  save(knowledge)
  mkdirSync(join(folder, 'index.db'))
  assert.deepEqual(knowledge.find(search()), [])
  assert.match(knowledge.problem()!, /index\.db/)
  assert.equal(knowledge.list().length, 1)
})

test('a broken counter file or an unwritable folder never makes a search throw', (t) => {
  const { knowledge, folder } = store(t)
  save(knowledge)
  writeFileSync(join(folder, 'counts.json'), '{ not json')
  assert.equal(knowledge.find(search()).length, 1)
  knowledge.used(['x'], true)
  assert.match(knowledge.problem()!, /counts\.json/)
  const nowhere = store(t, { folder: join(folder, 'counts.json', 'below') }).knowledge
  assert.deepEqual(nowhere.find(search()), [])
  assert.ok(nowhere.problem())
  assert.deepEqual(nowhere.list(), [])
})

test('a file name with characters that steer a terminal is not taken as an id', (t) => {
  const { knowledge, folder } = store(t)
  writeLesson(folder, 'red\u001b[31m', 'title: No such table messages', 'Create it first.')
  assert.deepEqual(knowledge.list(), [])
  assert.ok(!knowledge.problem()!.includes('\u001b'))
})
