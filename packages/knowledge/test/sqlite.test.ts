import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSqlite } from '../src/sqlite.ts'
import { save, search, store } from './fixture.ts'

// Stands in for other versions of Node: ones that warn, and ones whose SQLite was built differently.

test('only the notice about SQLite is kept back', (t) => {
  const real = process.getBuiltinModule
  const warned: string[] = []
  t.mock.method(process, 'emitWarning', (warning: string) => { warned.push(warning) })
  t.mock.method(process, 'getBuiltinModule', (name: string) => {
    process.emitWarning('SQLite is an experimental feature and might change at any time', 'ExperimentalWarning')
    process.emitWarning('something else')
    return real(name)
  })
  assert.ok(loadSqlite())
  process.emitWarning('afterwards: SQLite is an experimental feature')
  assert.deepEqual(warned, ['something else', 'afterwards: SQLite is an experimental feature'])
})

test('without full text search, a search finds nothing and says so', (t) => {
  const { knowledge } = store(t)
  save(knowledge)
  const { DatabaseSync } = loadSqlite()!
  const exec = DatabaseSync.prototype.exec
  t.mock.method(DatabaseSync.prototype, 'exec', function (this: InstanceType<typeof DatabaseSync>, sql: string) {
    if (sql.includes('fts5')) throw new Error('no such module: fts5')
    exec.call(this, sql)
  })
  assert.deepEqual(knowledge.find(search()), [])
  assert.match(knowledge.problem()!, /no full text search/)
})
