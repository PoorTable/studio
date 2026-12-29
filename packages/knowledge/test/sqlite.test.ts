import { loadSqlite } from '@studio/project'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { save, search, store } from './fixture.ts'

// Stands in for a Node whose SQLite was built differently.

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
