import { loadSqlite } from '@studio/project'
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { kind } from './safe-files.ts'

/** The words of one lesson or guide, as `words` gives them. */
export interface Row { key: string; title: string; body: string }

export interface Rows { rows: Row[]; hash: string }

export const rowsOf = (rows: Row[]): Rows => ({ rows, hash: createHash('sha256').update(JSON.stringify(rows)).digest('hex') })

const NONE = 'so no lessons or guides are used'

/**
 * `index.db`: full text search over the lessons and guides. It's built from them alone, so a damaged
 * one is thrown away and built again. Nothing else is ever removed here.
 */
export function searchIndex(folder: string) {
  const file = join(folder, 'index.db')

  /** The keys of the rows that share a word with the query, best by SQLite's ranking first. Throws a message for the user. */
  return function match({ rows, hash }: Rows, query: string[]): string[] {
    const sqlite = loadSqlite()
    if (!sqlite) throw new Error(`This version of Node has no SQLite, ${NONE}. Use a Node version from nodejs.org.`)

    function search(): string[] {
      const database = new sqlite!.DatabaseSync(file, { timeout: 2000 })
      try {
        database.exec('BEGIN IMMEDIATE')
        database.exec('CREATE TABLE IF NOT EXISTS state (hash TEXT)')
        if (database.prepare('SELECT hash FROM state').get()?.hash !== hash) {
          database.exec('DROP TABLE IF EXISTS entries; CREATE VIRTUAL TABLE entries USING fts5(key UNINDEXED, title, body); DELETE FROM state')
          const insert = database.prepare('INSERT INTO entries VALUES (?, ?, ?)')
          for (const { key, title, body } of rows) insert.run(key, title, body)
          database.prepare('INSERT INTO state VALUES (?)').run(hash)
        }
        database.exec('COMMIT')
        if (query.length === 0) return []
        const any = query.map((word) => `"${word}"`).join(' OR ')
        return database.prepare('SELECT key FROM entries WHERE entries MATCH ? ORDER BY bm25(entries, 0, 3, 1), key')
          .all(any).map((row) => String(row.key))
      } finally {
        database.close()
      }
    }

    /** Messages for the failures that a new index wouldn't cure. */
    function hopeless(error: Error): void {
      if (/locked|busy/i.test(error.message)) throw new Error(`The search index is in use by another Studio, ${NONE} this time.`)
      if (/fts5/i.test(error.message)) throw new Error(`The SQLite in this version of Node has no full text search, ${NONE}. Use a Node version from nodejs.org.`)
    }

    try {
      mkdirSync(folder, { recursive: true })
      // Removing a link removes the link alone, never what it points to.
      if (kind(file) === 'link') rmSync(file)
      if (kind(file) !== undefined && kind(file) !== 'file') throw new Error(`it isn't an ordinary file`)
      try {
        return search()
      } catch (error) {
        hopeless(error as Error)
        rmSync(file, { force: true })
        rmSync(`${file}-journal`, { force: true })
        return search()
      }
    } catch (error) {
      const why = (error as Error).message
      if (why.includes(NONE)) throw error
      hopeless(error as Error)
      throw new Error(`The search index ${file} can't be built (${why}), ${NONE}.`)
    }
  }
}
