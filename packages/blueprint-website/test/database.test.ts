import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { newProject, write } from './project.ts'

const DATABASE = `import { change, open, row, rows, together } from './src/database.ts'\n`

const project = (t: TestContext) => newProject(t, {
  'src/features/habits/migrations/001-habits.sql': `
    CREATE TABLE habits (id INTEGER PRIMARY KEY, name TEXT NOT NULL) STRICT;
    CREATE TABLE done_days (habit INTEGER NOT NULL REFERENCES habits (id) ON DELETE CASCADE, day TEXT NOT NULL) STRICT;`,
})

/** Runs some lines of code in the project the way the site does, and returns the JSON that they print last. */
function run(folder: string, code: string): any {
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `${DATABASE}${code}`], { cwd: folder, encoding: 'utf8', stdio: 'pipe' }))
}

function failure(folder: string, code: string): string {
  return spawnSync(process.execPath, ['--input-type=module', '-e', `${DATABASE}${code}`], { cwd: folder, encoding: 'utf8' }).stderr
}

const ONE_HABIT = `change('INSERT INTO habits (name) VALUES (?)', 'Read'); change('INSERT INTO done_days VALUES (1, ?)', '2026-01-01');`
const COUNTS = `console.log(JSON.stringify([rows('SELECT * FROM habits').length, rows('SELECT * FROM done_days').length]))`

test('data stays after the program ends, and goes with what it belongs to', async (t) => {
  const folder = await project(t)
  assert.deepEqual(run(folder, `${ONE_HABIT} ${COUNTS}`), [1, 1])
  assert.deepEqual(run(folder, COUNTS), [1, 1])
  assert.deepEqual(run(folder, `change('DELETE FROM habits'); ${COUNTS}`), [0, 0])
})

test('changes made together all stay or none does', async (t) => {
  const folder = await project(t)
  assert.deepEqual(run(folder, `try { together(() => { ${ONE_HABIT} throw new Error('no') }) } catch {} ${COUNTS}`), [0, 0])
})

test('a table can be made anew in a migration without losing what belongs to it', async (t) => {
  const folder = await project(t)
  run(folder, `${ONE_HABIT} ${COUNTS}`)
  write(folder, {
    'src/features/habits/migrations/002-unique-names.sql': `
      CREATE TABLE new_habits (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE) STRICT;
      INSERT INTO new_habits SELECT id, name FROM habits;
      DROP TABLE habits;
      ALTER TABLE new_habits RENAME TO habits;`,
  })
  assert.deepEqual(run(folder, COUNTS), [1, 1])
  assert.deepEqual(run(folder, `change('DELETE FROM habits'); ${COUNTS}`), [0, 0], 'afterwards rows still go together')
})

test('a migration that leaves something without its owner is refused and changes nothing', async (t) => {
  const folder = await project(t)
  run(folder, `${ONE_HABIT} ${COUNTS}`)
  write(folder, { 'src/features/habits/migrations/002-clear.sql': 'DELETE FROM habits;' })
  assert.match(failure(folder, COUNTS), /002-clear\.sql doesn't work: rows in done_days belong to rows in habits that are gone/)
  write(folder, { 'src/features/habits/migrations/002-clear.sql': 'DELETE FROM done_days; DELETE FROM habits;' })
  assert.deepEqual(run(folder, COUNTS), [0, 0])
})

test('a migration that ran is not edited afterwards', async (t) => {
  const folder = await project(t)
  run(folder, COUNTS)
  write(folder, { 'src/features/habits/migrations/001-habits.sql': 'CREATE TABLE habits (id INTEGER PRIMARY KEY) STRICT;' })
  assert.match(failure(folder, COUNTS), new RegExp(`${join('src/features/habits/migrations/001-habits.sql')} has changed since it ran`))
})

test('after a migration that failed, the built site stops at every request instead of going on with old tables', async (t) => {
  const folder = await project(t)
  run(folder, `${ONE_HABIT} ${COUNTS}`)
  write(folder, { 'src/features/habits/migrations/002-broken.sql': 'ALTER TABLE habits ADD COLUMN color TEXT; DROP TABLE missing;' })
  const tries = "process.env.NODE_ENV = 'production'; const said = []; for (let i = 0; i < 3; i++) try { said.push(rows('SELECT * FROM habits').length) } catch (error) { said.push(error.message) }"
  const said = run(folder, `${tries} console.log(JSON.stringify(said))`) as string[]
  assert.equal(said.length, 3)
  for (const each of said) assert.match(String(each), /002-broken\.sql doesn't work: no such table: missing/)
})
