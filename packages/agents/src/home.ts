import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'

/** Where Studio keeps its own files: `STUDIO_HOME`, or `~/.studio`. */
export function studioHome(): string {
  return process.env.STUDIO_HOME || join(homedir(), '.studio')
}

/** Creates an agent's folder, closed to other users of this computer. Sign-ins are stored in it. */
export async function createAgentHome(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 })
}

/** Shorter values also occur in normal words, and hiding those would garble the text. */
const SHORTEST_SECRET = 8

/** Replaces every secret in `text`, longest first in case one contains another. */
export function redact(text: string, secrets: string[]): string {
  return secrets
    .filter((secret) => secret.length >= SHORTEST_SECRET)
    .toSorted((a, b) => b.length - a.length)
    .reduce((result, secret) => result.replaceAll(secret, '[hidden]'), text)
}

/** The first of these paths that doesn't hold the user's home folder. Opening that one would open everything. */
export function closestSafe(candidates: string[], home: string): string {
  const holdsHome = (path: string) => `${home}${sep}`.startsWith(path.endsWith(sep) ? path : path + sep)
  return candidates.find((path) => !holdsHome(path)) ?? candidates.at(-1)!
}
