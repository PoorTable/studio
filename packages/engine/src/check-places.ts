import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { removeFolder } from './leftovers.ts'
import { lock } from './lock.ts'

const LOCK = '.lock'

/**
 * A new folder for one check, below `all`. The file next to it is locked as long as the check runs, however
 * that ends, so whatever has no locked file was left by a check that was killed and goes first.
 */
export async function checkPlace(all: string): Promise<{ folder: string; remove(): Promise<void> }> {
  await mkdir(all, { recursive: true, mode: 0o700 })
  const ids = new Set((await readdir(all)).map((name) => basename(name, LOCK)))
  await Promise.all([...ids].map((id) => clear(join(all, id))))
  for (;;) {
    const folder = join(all, randomUUID())
    const unlock = lock(folder + LOCK)
    // Another check that starts right now may have taken the new file for an old one.
    if (!unlock || !existsSync(folder + LOCK)) {
      unlock?.()
      continue
    }
    await mkdir(folder, { mode: 0o700 })
    return {
      folder,
      async remove() {
        await removeFolder(folder)
        await rm(folder + LOCK, { force: true })
        unlock()
      },
    }
  }
}

async function clear(folder: string): Promise<void> {
  const unlock = lock(folder + LOCK)
  if (!unlock) return // In use.
  await removeFolder(folder)
  await rm(folder + LOCK, { force: true })
  unlock()
}
