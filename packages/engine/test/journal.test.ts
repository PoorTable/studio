import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { JournalError, openJournal } from '../src/journal.ts'
import { at } from './story.ts'

const [one, two] = [at({ is: 'paused' }), at({ is: 'continued' })]

test('gives back what was written, in order, also to the next reader', (t) => {
  const file = join(tempFolder(t), '.studio', 'journal.jsonl')
  const journal = openJournal(file)
  assert.deepEqual(journal.events, [])
  journal.append([one])
  journal.append([two, one])
  journal.close()
  assert.deepEqual(openJournal(file).events, [one, two, one])
  assert.equal(readFileSync(file, 'utf8').split('\n').length, 4)
})

test('drops a last line that was cut off, and goes on after the line before it', (t) => {
  const file = join(tempFolder(t), 'journal.jsonl')
  for (const torn of ['{"is":"pau', JSON.stringify(two), '\0\0\0']) {
    writeFileSync(file, `${JSON.stringify(one)}\n${torn}`)
    const journal = openJournal(file)
    assert.deepEqual(journal.events, [one])
    journal.append([two])
    journal.close()
    assert.deepEqual(openJournal(file).events, [one, two])
  }
})

test('says which line is damaged instead of guessing, and leaves the file alone', (t) => {
  const file = join(tempFolder(t), 'journal.jsonl')
  const damaged = `${JSON.stringify(one)}\n{"is":\n${JSON.stringify(two)}\n`
  writeFileSync(file, damaged)
  assert.throws(() => openJournal(file), (error) => error instanceof JournalError && /line 2/.test(error.message))
  appendFileSync(file, '')
  assert.equal(readFileSync(file, 'utf8'), damaged)
})

test('says so when the journal can not be opened', (t) => {
  const folder = join(tempFolder(t), 'journal.jsonl')
  mkdirSync(folder)
  assert.throws(() => openJournal(folder), JournalError)
})
