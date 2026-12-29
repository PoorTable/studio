import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readFile, readlink, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { pathOutside } from '@studio/project'
import { lookAt } from './files.ts'

const run = promisify(execFile)
const LARGEST_FILE = 100 * 1024 * 1024

// The project's `.git/config` is untrusted. Each of these closes one way for it to start a program or hide a file.
const SAFE = [
  '--no-pager', '--literal-pathspecs',
  '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.pager=cat', '-c', 'core.excludesFile=/dev/null',
  '-c', 'core.precomposeUnicode=true', '-c', 'log.showSignature=false', '-c', 'protocol.allow=never', '-c', 'safe.bareRepository=explicit',
]

async function git(root: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', [...SAFE, '-C', root, ...args], {
    // Nothing is taken over from the caller, and the project may bring a `git` of its own.
    env: {
      PATH: pathOutside(root),
      LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CEILING_DIRECTORIES: dirname(root),
      GIT_WORK_TREE: root,
      GIT_ALLOW_PROTOCOL: 'none',
      GIT_NO_LAZY_FETCH: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_TERMINAL_PROMPT: '0',
    },
    timeout: 20_000,
    maxBuffer: 64 * 1024 * 1024,
  })
  return stdout
}

/** Git's name for a file with this content, worked out here, so that no filter of the project takes part. */
const blobHash = (content: Buffer, like: string) =>
  createHash(like.length === 64 ? 'sha256' : 'sha1').update(`blob ${content.length}\0`).update(content).digest('hex')

/** The files of a commit, or of one folder in it, by path. */
async function filesOf(root: string, commit: string, folder?: string): Promise<Map<string, { mode: string; hash: string }>> {
  const listed = await git(root, ['ls-tree', '-r', '-z', '--full-tree', commit, ...(folder ? ['--', folder] : [])])
  return new Map(listed.split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t')
    const [mode, , hash] = line.slice(0, tab).split(' ')
    return [line.slice(tab + 1), { mode: mode!, hash: hash! }]
  }))
}

export interface Saved {
  /** The last commit that changed the result file, or null. */
  commit: string | null
  /** Why that commit doesn't prove this result, in words for the user. */
  problem: string | null
  /** Whether a file of the task is in that commit with this content. */
  holds(path: string, content: Buffer): boolean
}

/** Asks Git which commit holds this version of a result, and what else is in it from the same folder. */
export async function savedIn(project: string, folder: string): Promise<Saved> {
  const unsaved = (problem: string): Saved => ({ commit: null, problem, holds: () => false })
  try {
    const root = await realpath(project)
    // Without this, Git could answer from a repository around the project.
    if (!existsSync(join(root, '.git'))) return unsaved('The result is not saved in Git: the project has no repository.')
    const result = `${folder}/result.json`
    const commit = (await git(root, ['log', '-1', '--format=%H', '--no-show-signature', '--no-ext-diff', '--no-textconv', '--', result])).trim()
    if (!/^[0-9a-f]{40,64}$/.test(commit)) return unsaved('The result is not saved in Git.')
    const files = await filesOf(root, commit, folder)
    const holds = (path: string, content: Buffer) => {
      const hash = files.get(path)?.hash
      return hash !== undefined && hash === blobHash(content, hash)
    }
    const problem = holds(result, await readFile(join(root, result))) ? null : 'The result file was changed since this commit.'
    return { commit, problem, holds }
  } catch {
    return unsaved("The result is not saved in Git, or Git couldn't be asked.")
  }
}

async function differs(root: string, path: string, saved: { mode: string; hash: string }): Promise<boolean> {
  const { found, size } = await lookAt(root, path)
  if (saved.mode === '120000') return found !== 'link' || blobHash(await readlink(join(root, path), 'buffer'), saved.hash) !== saved.hash
  if (found !== 'file' || size > LARGEST_FILE) return true
  return blobHash(await readFile(join(root, path)), saved.hash) !== saved.hash
}

/**
 * The files outside `studio/` that aren't as they were in `commit`, committed or not. Null when that can't be told.
 * `git status` would run the project's filters, so the content is compared here.
 */
export async function changedSince(project: string, commit: string): Promise<string[] | null> {
  try {
    const root = await realpath(project)
    const saved = await filesOf(root, commit)
    const present = (await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])).split('\0').filter(Boolean)
    const changed = []
    for (const path of [...new Set([...saved.keys(), ...present])].sort()) {
      if (path.startsWith('studio/')) continue
      const before = saved.get(path)
      if (before ? await differs(root, path, before) : !/(^|\/)\.DS_Store$/.test(path) && (await lstat(join(root, path)).catch(() => null))) {
        changed.push(path)
      }
    }
    return changed
  } catch {
    return null
  }
}
