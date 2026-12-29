import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSqlite } from '../src/sqlite.ts'

// Stands in for versions of Node that warn.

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
