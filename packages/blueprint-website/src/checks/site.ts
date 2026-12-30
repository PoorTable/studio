import { serveConfined } from '@studio/boundary'
import { join } from 'node:path'
import { programIn, type Room, type Rooms } from './rooms.ts'

/** A slow or busy computer gets a second and longer try, because that isn't the agent's fault. */
const READY_WITHIN_MS = [3 * 60_000, 9 * 60_000]

export interface Site {
  port: number
  /** The database that the site uses. Tests put their data there. */
  database: string
  /** What it has printed so far. Untrusted. */
  printed(): string
  stop(): Promise<void>
}

/** The project's own code keeps the site from starting. */
export class NotBuilt extends Error {
  /** What it printed. Untrusted. */
  readonly output: string
  constructor(message: string) {
    super(message)
    this.output = message.replace(/^[^\n]*It printed:\n/, '')
  }
}

/** Builds the site of a room and serves it. Throws `NotBuilt` when the project's code is the reason that it can't. */
export async function openSite(copy: string, rooms: Rooms, { policy, env }: Room, signal: AbortSignal, readyWithinMs = READY_WITHIN_MS): Promise<Site> {
  const shared = await rooms.shared()
  const database = join(shared, 'site.db')
  const next = programIn(copy, 'next/dist/bin/next')
  // The database is all that the site and the tests share. HOME stays the site's own.
  const start = ([limit, ...more]: number[]): ReturnType<typeof serveConfined> => serveConfined({ ...policy, agentHome: shared }, (port) => ['sh', '-c', 'rm -rf .next && node "$0" build && exec node "$0" start --hostname 127.0.0.1 --port "$1"', next, String(port)], {
    env: { ...env, HOME: policy.agentHome, DATABASE_FILE: database }, signal, readyWithinMs: limit,
  }).catch((error: Error) => {
    if (error.message.startsWith('The server ended')) throw new NotBuilt(error.message)
    if (!error.message.startsWith("The server didn't answer")) throw error
    if (more.length > 0) return start(more)
    throw new NotBuilt(`It wasn't ready after ${limit! / 60_000} minutes, in the second try. Something in the code may repeat itself without end, or wait for something that never comes.`)
  })
  const site = await start(readyWithinMs)
  return { port: Number(new URL(site.url).port), database, printed: site.printed, stop: site.stop }
}
