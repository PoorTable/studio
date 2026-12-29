import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export interface Saved {
  /** The last commit that changed the file, or null. */
  commit: string | null
  /** Why that commit doesn't prove this file, in words for the user. */
  problem: string | null
}

// The project's `.git/config` is untrusted. Each of these closes one way for it to start a program.
const SAFE = [
  '--no-pager', '--literal-pathspecs',
  '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.pager=cat',
  '-c', 'log.showSignature=false', '-c', 'protocol.allow=never', '-c', 'safe.bareRepository=explicit',
]

async function git(project: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', [...SAFE, '-C', project, ...args], {
    // Nothing is taken over from the caller, and a relative entry in PATH could name a file in the project.
    env: {
      PATH: (process.env.PATH ?? '').split(delimiter).filter((each) => isAbsolute(each)).join(delimiter),
      LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CEILING_DIRECTORIES: dirname(project),
      GIT_WORK_TREE: project,
      GIT_ALLOW_PROTOCOL: 'none',
      GIT_NO_LAZY_FETCH: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_TERMINAL_PROMPT: '0',
    },
    timeout: 20_000,
  })
  return stdout.trim()
}

/** Asks Git which commit holds this version of a file. */
export async function savedIn(project: string, path: string): Promise<Saved> {
  try {
    const root = await realpath(project)
    // Without this, Git could answer from a repository around the project.
    if (!existsSync(join(root, '.git'))) return { commit: null, problem: 'The result is not saved in Git: the project has no repository.' }
    const commit = await git(root, ['log', '-1', '--format=%H', '--no-show-signature', '--no-ext-diff', '--no-textconv', '--', path])
    if (!/^[0-9a-f]{40,64}$/.test(commit)) return { commit: null, problem: 'The result is not saved in Git.' }
    const committed = (await git(root, ['ls-tree', commit, '--', path])).split(/\s+/)[2]
    const now = await git(root, ['hash-object', '--no-filters', '--', path])
    if (committed === now) return { commit, problem: null }
    return { commit, problem: 'The result file was changed since this commit.' }
  } catch {
    return { commit: null, problem: "The result is not saved in Git, or Git couldn't be asked." }
  }
}
