import { gitCommand, type GitPlace } from '@studio/project'
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { buffer, text } from 'node:stream/consumers'
import { promisify } from 'node:util'

/** The message is Git's own, or says what the user can do. */
export class GitError extends Error {
  override readonly name = 'GitError'
}

/** With a `workTree`, a command reads or writes files, so the project's filters are switched off. */
export type Place = GitPlace

export interface GitOptions {
  input?: Buffer | string
  cwd?: string
  /** Codes besides 0 that aren't an error. */
  allow?: number[]
  /** Another list of prepared files than the user's own. */
  index?: string
  mayCopy?: boolean
  signal?: AbortSignal
}

const STUDIO = { GIT_AUTHOR_NAME: 'Studio', GIT_AUTHOR_EMAIL: 'studio@localhost', GIT_COMMITTER_NAME: 'Studio', GIT_COMMITTER_EMAIL: 'studio@localhost' }

/** These can start a hook without reading any file of the project. */
const CHANGES_REFS = new Set(['fast-import', 'update-ref'])

/** How long a stopped Git may take to tidy up. */
const PATIENCE_MS = 2000

/**
 * Runs Git with settings of our own only, not with those of the computer, the user or the project.
 * Never use it on a folder that an agent or generated code could write to.
 */
export async function git(place: Place, args: string[], options: GitOptions = {}): Promise<Buffer> {
  const { signal, index, mayCopy } = options
  const command = gitCommand(place, { mayCopy, settings: place.gitDir && (place.workTree || CHANGES_REFS.has(args[0]!)) ? await programsOff(place) : {} })
  const program = await programIn(command.env)
  if (signal?.aborted) throw new GitError('Git was stopped.')
  const child = spawn(program, [...command.args, ...args], {
    env: { ...command.env, ...STUDIO, ...(index && { GIT_INDEX_FILE: index }) }, cwd: options.cwd ?? place.workTree ?? place.gitDir, stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stdin.on('error', () => {}) // It ended early, which its code reports.
  child.stdin.end(options.input)
  const stopped = Promise.withResolvers<never>()
  const stop = () => {
    const force = setTimeout(() => child.kill('SIGKILL'), PATIENCE_MS)
    // Not `close`, because a program that Git started may hold on to the output for longer.
    child.once('exit', () => {
      clearTimeout(force)
      stopped.reject(new GitError('Git was stopped.'))
      child.stdout.destroy()
      child.stderr.destroy()
    })
    child.kill()
  }
  signal?.addEventListener('abort', stop)
  try {
    const code = new Promise<number | null>((resolve, reject) => child.once('error', reject).once('close', resolve))
    const [output, errors, ended] = await Promise.race([stopped.promise, Promise.all([buffer(child.stdout), text(child.stderr), code])])
    if (ended === 0 || options.allow?.includes(ended ?? -1)) return output
    throw new GitError(`git ${args[0]}: ${errors.trim().slice(-2000) || `ended with ${ended}`}`)
  } catch (error) {
    if (error instanceof GitError) throw error
    throw new GitError((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Studio needs Git. Install it, then continue.' : (error as Error).message)
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}

/** Every setting that would switch off a program of the project's own, wherever its attributes are written. */
async function programsOff(place: Place): Promise<Record<string, string>> {
  const names = parts(await git({ ...place, workTree: undefined }, ['config', '--includes', '--name-only', '-z', '--list']))
  const off: Record<string, string> = {}
  for (const name of names) {
    const [, driver] = /^(filter\.[^]*|hook\.[^]*)\.[^.]+$/.exec(name) ?? []
    if (driver === undefined) continue
    // Git would take what follows the sign for the value, and leave the program on.
    if (driver.includes('=')) throw new GitError(`The Git settings of ${place.outside} name a program in a way that Studio can't switch off: ${driver}. Remove it from .git/config, then continue.`)
    if (driver.startsWith('hook.')) off[`${driver}.enabled`] = 'false'
    else Object.assign(off, { [`${driver}.clean`]: '', [`${driver}.smudge`]: '', [`${driver}.process`]: '', [`${driver}.required`]: 'false' })
  }
  return off
}

const programs = new Map<string, Promise<string>>()

/** The real program. What macOS has in `/usr/bin` looks for it each time, which takes longer than most commands. */
function programIn(env: Record<string, string>): Promise<string> {
  const path = env.PATH!
  const known = programs.get(path) ?? promisify(execFile)('git', ['--exec-path'], { env }).then(({ stdout }) => {
    const real = join(stdout.trim(), 'git')
    return existsSync(real) ? real : 'git'
  }, () => 'git')
  programs.set(path, known)
  return known
}

/** What a command prints, as one line of text. */
export async function gitLine(place: Place, args: string[], options?: GitOptions): Promise<string> {
  return (await git(place, args, options)).toString('utf8').trim()
}

/** What a command prints with `-z`. */
export function parts(output: Buffer): string[] {
  return output.toString('utf8').split('\0').filter((part) => part !== '')
}
