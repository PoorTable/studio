import { lstat, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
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
