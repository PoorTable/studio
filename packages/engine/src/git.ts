import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { buffer, text } from 'node:stream/consumers'
import { promisify } from 'node:util'

/** The message is Git's own, or says what the user can do. */
export class GitError extends Error {
  override readonly name = 'GitError'
}

/** Which repository a command is about. Always named, so that Git never looks for one itself. */
export interface Place {
  gitDir: string
  workTree?: string
}

// Overrides whatever a repository's own settings say. Nothing may start a program or change a file's content on the way.
const SETTINGS = {
  'core.hooksPath': '/dev/null', 'core.fsmonitor': 'false', 'core.attributesFile': '/dev/null', 'core.excludesFile': '/dev/null',
  'core.autocrlf': 'false', 'core.protectHFS': 'true', 'core.protectNTFS': 'true', 'core.quotePath': 'false', 'core.precomposeUnicode': 'true',
  'commit.gpgSign': 'false', 'gc.auto': '0', 'maintenance.auto': 'false', 'submodule.recurse': 'false', 'fetch.recurseSubmodules': 'false',
  'credential.helper': '', 'advice.detachedHead': 'false', 'protocol.version': '2',
}

const STUDIO = { NAME: 'Studio', EMAIL: 'studio@localhost' }

function environment(): Record<string, string> {
  const own = ['PATH', 'HOME', 'TMPDIR', 'DEVELOPER_DIR'].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []))
  return {
    ...Object.fromEntries(own),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file', LC_ALL: 'C',
    GIT_AUTHOR_NAME: STUDIO.NAME, GIT_AUTHOR_EMAIL: STUDIO.EMAIL, GIT_COMMITTER_NAME: STUDIO.NAME, GIT_COMMITTER_EMAIL: STUDIO.EMAIL,
  }
}

/**
 * Runs Git with settings of our own only, not with those of the computer, the user or the project.
 * Never use it on a folder that an agent or generated code could write to.
 */
export async function git(place: Place | null, args: string[], options: { input?: Buffer | string; cwd?: string; allow?: number[] } = {}): Promise<Buffer> {
  const where = place ? [`--git-dir=${place.gitDir}`, ...(place.workTree ? [`--work-tree=${place.workTree}`] : [])] : []
  const settings = Object.entries(SETTINGS).flatMap(([name, value]) => ['-c', `${name}=${value}`])
  const child = spawn(await (program ??= findProgram()), [...settings, ...where, ...args], {
    env: environment(), cwd: options.cwd ?? place?.workTree ?? place?.gitDir, stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stdin.on('error', () => {}) // It ended early, which its code reports.
  child.stdin.end(options.input)
  const code = new Promise<number | null>((resolve, reject) => child.once('error', reject).once('close', resolve))
  const [output, errors, ended] = await Promise.all([buffer(child.stdout), text(child.stderr), code]).catch((error: NodeJS.ErrnoException) => {
    throw new GitError(error.code === 'ENOENT' ? 'Studio needs Git. Install it, then continue.' : error.message)
  })
  if (ended === 0 || options.allow?.includes(ended ?? -1)) return output
  throw new GitError(`git ${args[0]}: ${errors.trim().slice(-2000) || `ended with ${ended}`}`)
}

let program: Promise<string> | undefined

/** The real program. What macOS has in `/usr/bin` looks for it each time, which takes longer than most commands. */
async function findProgram(): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['--exec-path'], { env: environment() }).catch(() => ({ stdout: '' }))
  const real = join(stdout.trim(), 'git')
  return stdout && existsSync(real) ? real : 'git'
}

/** What a command prints, as one line of text. */
export async function gitLine(place: Place | null, args: string[]): Promise<string> {
  return (await git(place, args)).toString('utf8').trim()
}

/** What a command prints with `-z`. */
export function parts(output: Buffer): string[] {
  return output.toString('utf8').split('\0').filter((part) => part !== '')
}
