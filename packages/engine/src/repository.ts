import { existsSync } from 'node:fs'
import { mkdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { git, GitError, gitLine, parts } from './git.ts'
import { blobHash, readPlain } from './leftovers.ts'
import type { Draft } from './record.ts'

/** Files by path. Null means that the file is gone. A hash stands for content that the repository has. */
export type Files = Map<string, Buffer | { mode: string; hash: string } | null>

/** Every file of a commit by path. */
export type Tree = ReadonlyMap<string, { mode: string; hash: string }>

export interface NewCommit { parent: string | null; files: Files; message: string; name: string }

export type Repository = ReturnType<typeof openRepository>

/** Big enough for any file of a website. */
const FILE_LIMIT = 100 * 1024 * 1024

// Studio's own files, and recordings, which are too large for Git.
const EXCLUDED = '/.studio/\n/studio/evidence/**/*.webm\n/studio/evidence/**/*.mp4\n'

/**
 * The project's own repository. Work becomes a commit here before the project's folder or branch changes,
 * so a stop in between loses nothing. `refs/studio/` keeps what isn't part of the branch yet.
 */
export function openRepository(folder: string) {
  const place = { outside: folder, gitDir: join(folder, '.git'), workTree: folder }

  async function create(): Promise<void> {
    if (!existsSync(join(place.gitDir, 'HEAD'))) await git({ outside: folder }, ['init', '--quiet', '--template=', '--object-format=sha1', '-b', 'main', folder])
    await mkdir(join(place.gitDir, 'info'), { recursive: true })
    await writeFile(join(place.gitDir, 'info/exclude'), EXCLUDED)
  }

  const trees = new Map<string, Promise<Tree>>()

  /** A commit never changes, so the latest few are kept. */
  function tree(commit: string): Promise<Tree> {
    const known = trees.get(commit) ?? readTree(commit)
    trees.delete(commit)
    trees.set(commit, known)
    known.catch(() => trees.delete(commit))
    if (trees.size > 12) trees.delete(trees.keys().next().value!)
    return known
  }

  async function readTree(commit: string): Promise<Tree> {
    return new Map(parts(await git(place, ['ls-tree', '-r', '-z', '--full-tree', commit])).map((line) => {
      const [about, path] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)]
      const [mode, , hash] = about.split(' ')
      return [path, { mode: mode!, hash: hash! }]
    }))
  }

  /** The content of a file, or null when the commit doesn't have it. */
  async function read(commit: string, path: string): Promise<Buffer | null> {
    const file = (await tree(commit)).get(path)
    return file?.mode.startsWith('100') ? git(place, ['cat-file', 'blob', file.hash]) : null
  }

  /** Makes a commit from content, without the project's folder, its index or its branch. */
  async function write({ parent, files, message, name }: NewCommit): Promise<string> {
    const before = parent ? await tree(parent) : new Map() as Tree
    const modeOf = (path: string) => (before.get(path)?.mode === '100755' ? '100755' : '100644')
    const pieces: (string | Buffer)[] = [
      `commit refs/studio/${name}\nmark :1\ncommitter Studio <studio@localhost> ${Math.floor(Date.now() / 1000)} +0000\n`,
      ...data(Buffer.from(message)),
      parent ? `from ${parent}\n` : '',
    ]
    // Gone files first, because a folder may take the place of a file.
    for (const [path, content] of files) if (content === null) pieces.push(`D ${quoted(path)}\n`)
    for (const [path, content] of files) {
      if (content === null) continue
      if (Buffer.isBuffer(content)) pieces.push(`M ${modeOf(path)} inline ${quoted(path)}\n`, ...data(content))
      else pieces.push(`M ${content.mode} ${content.hash} ${quoted(path)}\n`)
    }
    pieces.push('\nget-mark :1\ndone\n')
    const input = Buffer.concat(pieces.map((piece) => (typeof piece === 'string' ? Buffer.from(piece) : piece)))
    return (await git(place, ['fast-import', '--quiet', '--done', '--force', '--date-format=raw'], { input })).toString('utf8').trim()
  }

  /** The files of `commit` as a single commit on top of `parent`. */
  async function squash(commit: string, parent: string, message: string): Promise<string> {
    return (await git(place, ['commit-tree', `${commit}^{tree}`, '-p', parent], { input: message })).toString('utf8').trim()
  }

  /** The commit that a draft was made on. */
  async function parentOf(commit: string): Promise<string> {
    return gitLine(place, ['rev-parse', '--verify', `${commit}^`])
  }

  async function head(): Promise<string | null> {
    return (await git(place, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { allow: [1] })).toString('utf8').trim() || null
  }

  /**
   * Brings the project's folder and branch to a commit that follows the current one. Can be cut off anywhere
   * and repeated: each file may be as before or as after. Anything else is the user's, and is never overwritten.
   */
  async function moveTo(commit: string): Promise<void> {
    const from = await head()
    if (from === commit) return
    const [before, after] = [from ? await tree(from) : new Map() as Tree, await tree(commit)]
    const changed = differences(before, after)
    for (const path of changed) {
      const now = await contentHash(folder, path)
      if (now !== null && now !== before.get(path)?.hash && now !== after.get(path)?.hash) {
        throw new GitError(`You have just changed ${path}, and Studio wants to save its own work there. Undo your change or commit it, then continue.`)
      }
    }
    await git(place, ['read-tree', commit])
    const written = changed.filter((path) => after.has(path))
    if (written.length > 0) await git(place, ['checkout-index', '--force', '-z', '--stdin'], { input: written.join('\0') })
    for (const path of changed.filter((path) => !after.has(path))) await removeWithFolders(folder, path)
    await git(place, ['update-ref', '-m', 'studio', 'HEAD', commit])
  }

  /** The commit that holds the user's own changes since `last`, or null when there are none. Commits what isn't yet. */
  async function changedByUser(last: string): Promise<string | null> {
    for (const [file, what] of Object.entries(UNFINISHED)) {
      if (existsSync(join(place.gitDir, file))) throw new GitError(`The project in ${folder} is in the middle of a ${what}. Finish it, then continue.`)
    }
    const [now, status] = await Promise.all([head(), git(place, ['status', '--porcelain', '-z', '--untracked-files=normal', '--ignore-submodules=all'])])
    if (now !== last) {
      const shared = now && (await git(place, ['merge-base', now, last], { allow: [1] })).toString('utf8').trim()
      if (shared !== last) {
        throw new GitError(`The history of ${folder} no longer holds the work that Studio saved last (${last.slice(0, 10)}). Bring it back, for example with “git merge ${last.slice(0, 10)}”, then continue.`)
      }
    }
    if (status.length === 0) return now === last ? null : now
    await git(place, ['add', '--all', '--', '.'])
    await git(place, ['commit', '--quiet', '--no-verify', '--allow-empty', '-m', 'Keep changes made by hand'])
    return head()
  }

  /** Whether the folder or its branch holds anything else than this commit. Only looks. */
  async function differsFrom(commit: string): Promise<boolean> {
    const [now, status] = await Promise.all([head(), git(place, ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignore-submodules=all'])])
    return now !== commit || status.length > 0
  }

  /** The same work on top of another commit. Null when both changed the same file. */
  async function onto(base: string, draft: Draft, name: string): Promise<string | null> {
    if (draft.base === base) return draft.commit
    const [old, work, current] = await Promise.all([tree(draft.base), tree(draft.commit), tree(base)])
    const changed = differences(old, work)
    if (changed.some((path) => old.get(path)?.hash !== current.get(path)?.hash)) return null
    return write({ parent: base, files: new Map(changed.map((path) => [path, work.get(path) ?? null])), message: 'Work in progress', name })
  }

  /**
   * Puts a commit into a new folder with a Git of its own: no remote, no shared objects, no path to the project.
   * With `head`, the files are those of `commit`, and Git shows them as changes since `head`.
   */
  async function copyTo(target: string, commit: string, { history, head }: { history: number | null; head?: string }): Promise<void> {
    const copy = { outside: folder, gitDir: join(target, '.git'), workTree: target }
    await git({ outside: folder }, ['init', '--quiet', '--template=', '--object-format=sha1', '-b', 'main', target])
    await git(copy, ['fetch', '--quiet', '--no-tags', ...(history ? [`--depth=${history}`] : []), folder, commit, ...(head ? [head] : [])])
    await git(copy, ['checkout', '--quiet', '-B', 'main', commit])
    if (head) await git(copy, ['reset', '--quiet', '--mixed', head])
    await Promise.all(['FETCH_HEAD', 'ORIG_HEAD', 'logs'].map((name) => rm(join(copy.gitDir, name), { recursive: true, force: true })))
  }

  /** What changed between two commits, as text for a packet. */
  async function difference(from: string, to: string): Promise<string> {
    return (await git(place, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', from, to])).toString('utf8')
  }

  async function forgetDrafts(): Promise<void> {
    const names = (await gitLine(place, ['for-each-ref', '--format=%(refname)', 'refs/studio/'])).split('\n').filter(Boolean)
    if (names.length > 0) await git(place, ['update-ref', '--stdin'], { input: names.map((name) => `delete ${name}\n`).join('') })
  }

  return { folder, place, create, tree, read, write, squash, parentOf, head, moveTo, changedByUser, differsFrom, onto, copyTo, difference, forgetDrafts }
}

const UNFINISHED = { MERGE_HEAD: 'merge', CHERRY_PICK_HEAD: 'cherry-pick', REVERT_HEAD: 'revert', 'rebase-merge': 'rebase', 'rebase-apply': 'rebase' }

/** The paths that two commits don't have in common. */
export function differences(a: Tree, b: Tree): string[] {
  const paths = new Set([...a.keys(), ...b.keys()])
  return [...paths].filter((path) => a.get(path)?.hash !== b.get(path)?.hash || a.get(path)?.mode !== b.get(path)?.mode)
}

/** Null when there is nothing. A folder, a link or a pipe has no content that Studio could have written. */
async function contentHash(folder: string, path: string): Promise<string | null> {
  const found = await readPlain(folder, path, FILE_LIMIT)
  if (found.bytes) return blobHash(found.bytes)
  return found.missing ? null : 'not a file'
}

async function removeWithFolders(folder: string, path: string): Promise<void> {
  await rm(join(folder, path), { force: true })
  for (let above = dirname(path); above !== '.'; above = dirname(above)) {
    try {
      await rmdir(join(folder, above))
    } catch {
      return // It holds something else.
    }
  }
}

function data(content: Buffer): (string | Buffer)[] {
  return [`data ${content.length}\n`, content, '\n']
}

function quoted(path: string): string {
  return `"${path.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`
}
