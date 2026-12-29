import assert from 'node:assert/strict'
import { test } from 'node:test'
import { save, search, store, writeLesson } from './fixture.ts'

test('a long failure is searched at its beginning and its end', (t) => {
  const { knowledge } = store(t)
  save(knowledge)
  const noise = 'at Object.frame (node:internal/modules/loader:1234:17)\n'.repeat(3000)
  const found = (text: string) => knowledge.find(search({ text })).length
  assert.equal(found(`SqliteError: no such table: messages\n${noise}`), 1)
  assert.equal(found(`${noise}SqliteError: no such table: messages`), 1)
  assert.equal(found(`${noise}SqliteError: no such table: messages\n${noise}`), 0)
  // Many different words count the same way: the first and the last ones.
  const many = Array.from({ length: 100 }, (_, each) => `word${each.toString(36)}x`).join(' ')
  assert.equal(found(`SqliteError: no such table: messages ${many}`), 1)
  assert.equal(found(`${many} SqliteError: no such table: messages`), 1)
  assert.equal(found(`${many} SqliteError: no such table: messages ${many.replaceAll('word', 'more')}`), 0)
})

test('5,000 lessons don\'t hold up the page', (t) => {
  const { knowledge, folder } = store(t)
  const words = ['button', 'header', 'label', 'route', 'table', 'image', 'status', 'layout', 'locale', 'cookie']
  for (let each = 0; each < 5000; each += 1) {
    writeLesson(folder, `lesson-${each}`, `title: Note ${each} about the ${words[each % 10]}`, `When the ${words[(each * 3) % 10]} breaks, look at the ${words[(each * 7) % 10]} and number ${each}. `.repeat(5))
  }
  const many = Array.from({ length: 800 }, (_, each) => `word${each.toString(36)}x`).join(' ')
  const failure = `SqliteError: no such table: messages\n${words.join(' ')} ${many} `.repeat(20)
  knowledge.find(search({ text: failure }))
  // The time the processor spends on it, which other programs on the computer change far less than the clock.
  const times = [1, 2, 3, 4, 5].map(() => {
    const before = process.cpuUsage()
    knowledge.find(search({ text: failure }))
    const { user, system } = process.cpuUsage(before)
    return (user + system) / 1000
  }).sort((a, b) => a - b)
  t.diagnostic(`a search among 5,000 lessons took ${Math.round(times[2]!)} ms of the processor`)
  // Reading every file again would take several times as long.
  assert.ok(times[2]! < 400, `${times[2]} ms`)
  const changed = save(knowledge)
  assert.equal(knowledge.find(search())[0]?.id, changed.id)
})
