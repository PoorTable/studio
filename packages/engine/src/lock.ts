import { loadSqlite } from '@studio/project'
import { join } from 'node:path'

/** For whoever wants to lead the user to the Studio that is running. */
export class AlreadyRunning extends Error {
  override readonly name = 'AlreadyRunning'
}

/**
 * Keeps a second Studio out of the same folder, where both would work on the same apps. The lock is
 * SQLite's own, so it's gone with the process however that ends, and nothing has to be cleaned up.
 */
export function lockHome(home: string): () => void {
  const sqlite = loadSqlite()
  if (!sqlite) throw new Error('This version of Node comes without SQLite, which Studio needs. Install Node 24.5 or newer.')
  const database = new sqlite.DatabaseSync(join(home, 'studio.lock'))
  try {
    database.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE')
  } catch {
    database.close()
    throw new AlreadyRunning(`Studio is running already with the folder ${home}. Use that one, or stop it first.`)
  }
  return () => database.close()
}
