import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

/** Tests use a database of their own. */
const FILE = process.env.DATABASE_FILE ?? 'data/site.db'
const FEATURES = 'src/features'

/** Every row that a SELECT finds: `rows<Habit>('SELECT id, name FROM habits WHERE person = ?', person)`. */
export function rows<Row>(sql: string, ...values: SQLInputValue[]): Row[] {
  // SQLite's own objects can't be passed to client components, and copies can.
  return database().prepare(sql).all(...values).map((row) => ({ ...row }) as Row)
}

/** The first row that a SELECT finds. */
export function row<Row>(sql: string, ...values: SQLInputValue[]): Row | undefined {
  return rows<Row>(sql, ...values)[0]
}

/** Runs an INSERT, UPDATE or DELETE. Returns the id of the new row and how many rows changed. */
export function change(sql: string, ...values: SQLInputValue[]): { id: number; changed: number } {
  const { lastInsertRowid, changes } = database().prepare(sql).run(...values)
  return { id: Number(lastInsertRowid), changed: Number(changes) }
}

/** Runs several changes together. If one fails, none of them stays. */
export function together<Result>(work: () => Result): Result {
  const db = database()
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// Kept outside this module, because Next.js loads it again after every edit.
const kept = globalThis as { siteDatabase?: DatabaseSync }

function database(): DatabaseSync {
  if (kept.siteDatabase && process.env.NODE_ENV === 'production') return kept.siteDatabase
  const db = kept.siteDatabase ?? open(FILE)
  try {
    migrate(db)
  } catch (error) {
    // Not kept, so that the next visit fails too, instead of going on with the old tables.
    if (db !== kept.siteDatabase) db.close()
    throw error
  }
  kept.siteDatabase = db
  return db
}

/** Opens a database file, or `:memory:` for an empty one that is gone afterwards. */
export function open(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  return new DatabaseSync(file, { enableForeignKeyConstraints: true, timeout: 5000 })
}

/**
 * Runs the files in `src/features/<name>/migrations/` that haven't run yet, by their number:
 * every `001-…sql`, then every `002-…sql`.
 */
export function migrate(db: DatabaseSync): void {
  db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, sql TEXT NOT NULL) STRICT')
  const done = new Map(db.prepare('SELECT name, sql FROM migrations').all().map(({ name, sql }) => [name, sql]))
  for (const { name, sql } of migrationFiles()) {
    if (done.get(name) === sql) continue
    if (done.has(name)) throw new Error(`${name} has changed since it ran. Undo that and add a new file with the next number.`)
    // Otherwise DROP TABLE, which is part of making a table anew, would delete the rows of other tables that belong to it.
    db.exec('PRAGMA foreign_keys = OFF')
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(sql)
      const [lost] = db.prepare('PRAGMA foreign_key_check').all()
      if (lost) throw new Error(`rows in ${lost.table} belong to rows in ${lost.parent} that are gone. Delete them too.`)
      db.prepare('INSERT INTO migrations (name, sql) VALUES (?, ?)').run(name, sql)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw new Error(`${name} doesn't work: ${(error as Error).message}`, { cause: error })
    } finally {
      db.exec('PRAGMA foreign_keys = ON')
    }
  }
}

function migrationFiles(): { name: string; sql: string }[] {
  if (!existsSync(FEATURES)) return []
  return readdirSync(FEATURES)
    .map((feature) => join(FEATURES, feature, 'migrations'))
    .filter((folder) => existsSync(folder))
    .flatMap((folder) => readdirSync(folder).filter((file) => file.endsWith('.sql')).map((file) => ({ file, folder })))
    .toSorted((a, b) => a.file.localeCompare(b.file) || a.folder.localeCompare(b.folder))
    .map(({ file, folder }) => ({ name: join(folder, file), sql: readFileSync(join(folder, file), 'utf8') }))
}
