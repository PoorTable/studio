import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** For whoever wants to lead the user to the Studio that is running. */
export class AlreadyRunning extends Error {
  override readonly name = 'AlreadyRunning'
}

/**
 * Keeps a second Studio out of the same folder, where both would work on the same apps. The lock is
 * SQLite's own, so it's gone with the process however that ends, and nothing has to be cleaned up.
 */
export function lockHome(home: string): () => void {
  const database = new DatabaseSync(join(home, 'studio.lock'))
  try {
    database.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE')
  } catch {
    database.close()
    throw new AlreadyRunning(`Studio is running already with the folder ${home}. Use that one, or stop it first.`)
  }
  return () => database.close()
}
