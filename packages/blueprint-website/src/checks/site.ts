import { serveConfined } from '@studio/boundary'
import { join } from 'node:path'
import { programIn, type Room, type Rooms } from './rooms.ts'

const READY_WITHIN_MS = 3 * 60_000

export interface Site {
  port: number
  /** The database that the site uses. Tests put their data there. */
  database: string
  /** Ends it, and returns what it printed. Untrusted. */
  stop(): Promise<string>
}

/** Builds the site of a room and serves it. Throws with what the build printed when that doesn't work. */
export async function openSite(copy: string, rooms: Rooms, { policy, env }: Room, signal: AbortSignal): Promise<Site> {
  const shared = await rooms.shared()
  const database = join(shared, 'site.db')
  const next = programIn(copy, 'next/dist/bin/next')
  // The database is all that the site and the tests share. HOME stays the site's own.
  const site = await serveConfined({ ...policy, agentHome: shared }, (port) => ['sh', '-c', 'node "$0" build && exec node "$0" start --hostname 127.0.0.1 --port "$1"', next, String(port)], {
    env: { ...env, HOME: policy.agentHome, DATABASE_FILE: database }, signal, readyWithinMs: READY_WITHIN_MS,
  })
  return { port: Number(new URL(site.url).port), database, stop: async () => { await site.stop(); return site.ended } }
}
