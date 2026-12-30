import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

/** The settings of a login shell may print anything, so its answer stands between these. */
const MARK = '<studio-path>'
const LONGEST_ANSWER = 100_000

/**
 * PATH as the user's terminal has it. An app that was started by a double click gets only the system's
 * own folders. Null when the shell doesn't answer in time. Nothing else is taken from it.
 */
export function pathOfShell(shell: string, env: NodeJS.ProcessEnv, limitMs = 5000): Promise<string | null> {
  return new Promise((resolve) => {
    // Interactive, because many people set PATH in a file that only such a shell reads. In a group of its own, to end all of it.
    const child = spawn(shell, ['-ilc', `printf %s '${MARK}'; /usr/bin/env printenv PATH; printf %s '${MARK}'`], {
      stdio: ['ignore', 'pipe', 'ignore'], detached: true, env: { ...env, TERM: 'dumb', DISABLE_AUTO_UPDATE: 'true' },
    })
    let said = ''
    const end = () => {
      clearTimeout(timer)
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {
        // It never started, or all of it has ended.
      }
      child.stdout.destroy()
      const answer = said.split(MARK)[1]?.trim()
      resolve(answer && !answer.includes('\n') && said.split(MARK).length > 2 ? answer : null)
    }
    const timer = setTimeout(end, limitMs)
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      said = (said + text).slice(-LONGEST_ANSWER)
      if (said.split(MARK).length > 2) end()
    })
    child.once('error', end)
    child.once('close', end)
  })
}

/** Where people's tools usually lie, for when the shell says nothing. */
const USUAL = {
  darwin: ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin'],
  linux: ['/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin', '/snap/bin'],
}
const OF_USER = ['.local/bin', '.npm-global/bin', '.volta/bin', '.asdf/shims', '.local/share/mise/shims', '.bun/bin']
const OF_SYSTEM = ['/usr/bin', '/bin', '/usr/sbin', '/sbin']

export interface PathParts {
  /** The app's own folders. They win over everything of the user's. */
  first: string[]
  shell: string | null
  /** What this process was started with. */
  own: string | undefined
  home: string
  platform: NodeJS.Platform
}

/** The PATH for Studio's engine. */
export function searchPath({ first, shell, own, home, platform }: PathParts): string {
  const listed = [shell, own].flatMap((path) => path?.split(delimiter) ?? [])
  const usual = [...USUAL[platform === 'darwin' ? 'darwin' : 'linux'], ...OF_USER.map((folder) => join(home, folder)), ...(shell === null ? newestOfNvm(home) : [])]
  return [...new Set([...first, ...listed, ...usual, ...OF_SYSTEM].filter((folder) => isAbsolute(folder)))].join(delimiter)
}

function newestOfNvm(home: string): string[] {
  const versions = join(home, '.nvm/versions/node')
  try {
    const newest = readdirSync(versions).sort(new Intl.Collator('en', { numeric: true }).compare).at(-1)
    return newest ? [join(versions, newest, 'bin')] : []
  } catch {
    return []
  }
}
