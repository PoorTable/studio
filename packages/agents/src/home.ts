import { lstatSync, readFileSync, rmSync } from 'node:fs'
import { lstat, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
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

const LARGEST_SIGN_IN = 1_000_000

/** Reads a sign-in from an agent's folder. Agents can write there, so it follows no link. */
function readSignIn(agentHome: string, file: string): string | null {
  const path = join(agentHome, file)
  try {
    if (!lstatSync(dirname(path)).isDirectory()) return null
    const found = lstatSync(path)
    return found.isFile() && found.size <= LARGEST_SIGN_IN ? readFileSync(path, 'utf8') : null
  } catch {
    return null
  }
}

/** Whether someone signed in with a plan. Codex writes a key that it was given into the same file. */
export function isPlanSignIn(agentHome: string, file: string): boolean {
  const text = readSignIn(agentHome, file)
  if (text === null) return false
  try {
    const { OPENAI_API_KEY: key, tokens } = Object(JSON.parse(text))
    return Boolean(tokens) || !key
  } catch {
    return true // In a form that Studio doesn't know. The agent says whether it's good.
  }
}

/** Removes a sign-in that is really a key, so that a key stays only where Studio encrypts it. */
export function forgetKey(agentHome: string, file: string): void {
  if (readSignIn(agentHome, file) !== null && !isPlanSignIn(agentHome, file)) rmSync(join(agentHome, file), { force: true })
}
