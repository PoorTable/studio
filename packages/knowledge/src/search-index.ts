import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { kind } from './safe-files.ts'
import { loadSqlite } from './sqlite.ts'

export interface Entry {
  key: string
  /** The words of each, as `words` gives them. */
  title: string[]
  body: string[]
}

/** `index.db`: full text search over the entries. Built from them alone, so it can be deleted at any time. */
export function searchIndex(folder: string) {
  const file = join(folder, 'index.db')

  /** The entries that share a word with the query, best by SQLite's ranking first. Throws a message for the user. */
  return function match(entries: Entry[], query: string[]): string[] {
    const sqlite = loadSqlite()
    if (!sqlite) throw new Error('This version of Node has no SQLite, so no lessons or guides are used. Use a Node version from nodejs.org.')
    const found = kind(file)
    if (found !== undefined && found !== 'file') throw new Error(`${file} isn't an ordinary file, so no lessons or guides are used. Delete it.`)
    try {
      mkdirSync(folder, { recursive: true })
      const database = new sqlite.DatabaseSync(file, { timeout: 2000 })
      try {
        const rows = entries.map(({ key, title, body }) => [key, title.join(' '), body.join(' ')] as const)
        const state = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
        database.exec('BEGIN IMMEDIATE')
        database.exec('CREATE TABLE IF NOT EXISTS state (hash TEXT)')
        if (database.prepare('SELECT hash FROM state').get()?.hash !== state) {
          database.exec('DROP TABLE IF EXISTS entries; CREATE VIRTUAL TABLE entries USING fts5(key UNINDEXED, title, body); DELETE FROM state')
          const insert = database.prepare('INSERT INTO entries VALUES (?, ?, ?)')
          for (const row of rows) insert.run(...row)
          database.prepare('INSERT INTO state VALUES (?)').run(state)
        }
        database.exec('COMMIT')
        if (query.length === 0) return []
        const any = query.map((word) => `"${word}"`).join(' OR ')
        return database.prepare('SELECT key FROM entries WHERE entries MATCH ? ORDER BY bm25(entries, 0, 3, 1), key')
          .all(any).map((row) => String(row.key))
      } finally {
        database.close()
      }
    } catch (error) {
      const why = (error as Error).message
      if (/locked|busy/i.test(why)) throw new Error('The search index is in use by another Studio, so no lessons or guides are used this time.')
      if (/fts5/i.test(why)) throw new Error('The SQLite in this version of Node has no full text search, so no lessons or guides are used. Use a Node version from nodejs.org.')
      throw new Error(`The search index ${file} can't be used (${why}), so no lessons or guides are used. Delete it, and Studio builds it again.`)
    }
  }
}
