import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { createServer, type AddressInfo, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

/** A test, or `{ after }` from `node:test` for a whole file. What it's given first also runs first. */
interface Cleanup { after(work: () => void): void }

/** A folder in the temp folder, gone when the test ends. */
export function tempFolder(t: Cleanup, prefix = 'studio-'): string {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

/** Runs a server on this computer until the test ends, and returns its port. */
export async function listen(t: Cleanup, server: Server & { closeAllConnections?(): void }, port = 0, address = '127.0.0.1'): Promise<number> {
  await once(server.listen(port, address), 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections?.()
  })
  return (server.address() as AddressInfo).port
}

/** Changes variables until the test ends. */
export function setEnv(t: Cleanup, changes: Record<string, string | undefined>): void {
  const set = (values: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
  const before = Object.fromEntries(Object.keys(changes).map((name) => [name, process.env[name]]))
  t.after(() => set(before))
  set(changes)
}

/** Fails when something still adds to the file `beat`. */
export async function assertStopped(beat: string): Promise<void> {
  const size = () => (existsSync(beat) ? statSync(beat).size : 0)
  const before = size()
  await wait(500)
  assert.equal(size(), before, 'something is still running')
}

/** A port that nobody uses. */
export async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  return port
}
