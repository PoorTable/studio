import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

/**
 * Where the running Studio keeps its newest address, for a second one that leads there. Only this user
 * can read it, and no agent can.
 */
const fileIn = (home: string) => join(home, 'address.json')

export function keepAddress(home: string, url: string): void {
  writeFileSync(`${fileIn(home)}.new`, JSON.stringify({ process: process.pid, url }), { mode: 0o600 })
  renameSync(`${fileIn(home)}.new`, fileIn(home))
}

export function forgetAddress(home: string): void {
  rmSync(fileIn(home), { force: true })
}

/** The address of the Studio that is running. It may be just starting, so this waits a little. */
export async function runningAddress(home: string): Promise<string | null> {
  for (const end = performance.now() + 10_000; performance.now() < end; await wait(200)) {
    try {
      const { process: id, url } = JSON.parse(readFileSync(fileIn(home), 'utf8'))
      process.kill(id, 0) // Only asks whether it's there. One that was killed leaves its address behind.
      return url
    } catch {
      // Not there yet.
    }
  }
  return null
}
