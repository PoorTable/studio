import { existsSync } from 'node:fs'
import { lstat, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { SetupError } from './setup-error.ts'

/** Where Studio keeps its own files: `STUDIO_HOME`, or `~/.studio`. */
export function studioHome(): string {
  return process.env.STUDIO_HOME || join(homedir(), '.studio')
}

/**
 * Creates an agent's folder, closed to other users of this computer. Sign-ins are stored in it.
 * Refuses a link: agents can write to this folder, and a link would open whatever it leads to.
 */
export async function createAgentHome(path: string): Promise<void> {
  const existing = await lstat(path).catch(() => null)
  if (existing && !existing.isDirectory()) {
    throw new SetupError(`${path} isn't an ordinary folder. Look at where it leads, then delete it and try again.`)
  }
  try {
    await mkdir(path, { recursive: true, mode: 0o700 })
  } catch (error) {
    throw new SetupError(`Studio can't use the folder ${path}: ${(error as Error).message}`)
  }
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

/**
 * What a job needs to run Node and npm. Not the whole folder above `bin`: for `~/.local/bin/node`
 * that is `~/.local`, where other programs keep their sign-ins.
 */
export function nodePaths(node: string, home: string): string[] {
  const packages = join(dirname(dirname(node)), 'lib', 'node_modules')
  return [closestSafe([dirname(node), node], home), ...(existsSync(packages) ? [packages] : [])]
}
