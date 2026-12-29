import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openBranch } from './branch.ts'
import { git, gitLine, parts } from './git.ts'
import type { Draft } from './record.ts'

/** Files by path. Null means that the file is gone. A hash stands for content that the repository has. */
export type Files = Map<string, Buffer | { mode: string; hash: string } | null>

/** Every file of a commit by path. */
export type Tree = ReadonlyMap<string, { mode: string; hash: string }>

export interface NewCommit { parent: string | null; files: Files; message: string; name: string }

export type Repository = Core & ReturnType<typeof openBranch> & {
  /** The same one, whose Git stops with the signal. What only takes a moment, such as moving the branch, still runs to its end. */
  until(signal: AbortSignal): Repository
}

/** What the project's branch is moved with. */
export type Core = ReturnType<typeof openCommits>

// Studio's own files, and recordings, which are too large for Git.
const EXCLUDED = '/.studio/\n/studio/evidence/**/*.webm\n/studio/evidence/**/*.mp4\n'

/**
 * The project's own repository. Work becomes a commit here before the project's folder or branch changes,
 * so a stop in between loses nothing. `refs/studio/` keeps what isn't part of the branch yet.
 */
export function openRepository(folder: string, signal?: AbortSignal, trees: Trees = new Map()): Repository {
  const commits = openCommits(folder, signal, trees)
  return { ...commits, ...openBranch(commits, signal), until: (signal) => openRepository(folder, signal, trees) }
}

type Trees = Map<string, Promise<Tree>>

function openCommits(folder: string, signal: AbortSignal | undefined, trees: Trees) {
  const place = { outside: folder, gitDir: join(folder, '.git'), workTree: folder }
  /** Commands that touch no file of the project. */
  const inside = { outside: folder, gitDir: place.gitDir }

  async function create(): Promise<void> {
    if (!existsSync(join(place.gitDir, 'HEAD'))) await git({ outside: folder }, ['init', '--quiet', '--template=', '--object-format=sha1', '-b', 'main', folder])
    await mkdir(join(place.gitDir, 'info'), { recursive: true })
    await writeFile(join(place.gitDir, 'info/exclude'), EXCLUDED)
  }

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
    return new Map(parts(await git(inside, ['ls-tree', '-r', '-z', '--full-tree', commit])).map((line) => {
      const [about, path] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)]
      const [mode, , hash] = about.split(' ')
      return [path, { mode: mode!, hash: hash! }]
    }))
  }

  /** The content of a file, or null when the commit doesn't have it. */
  async function read(commit: string, path: string): Promise<Buffer | null> {
    const file = (await tree(commit)).get(path)
    return file?.mode.startsWith('100') ? git(inside, ['cat-file', 'blob', file.hash]) : null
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
    return (await git(inside, ['fast-import', '--quiet', '--done', '--force', '--date-format=raw'], { input, signal })).toString('utf8').trim()
  }

  /** The files of `commit` as a single commit on top of `parent`. It has a name, or Git would remove it if it has to wait for long. */
  async function squash(commit: string, parent: string, message: string, name: string): Promise<string> {
    const single = await gitLine(inside, ['commit-tree', `${commit}^{tree}`, '-p', parent], { input: message })
    await git(inside, ['update-ref', `refs/studio/${name}`, single])
    return single
  }

  /** The commit that a draft was made on. */
  async function parentOf(commit: string): Promise<string> {
    return gitLine(inside, ['rev-parse', '--verify', `${commit}^`])
  }

  async function messageOf(commit: string): Promise<string> {
    const text = (await git(inside, ['cat-file', 'commit', commit])).toString('utf8')
    return text.slice(text.indexOf('\n\n') + 2)
  }

  async function head(): Promise<string | null> {
    return await gitLine(inside, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { allow: [1] }) || null
  }

  /** Whether the folder or its branch holds anything else than this commit. Only looks. */
  async function differsFrom(commit: string): Promise<boolean> {
    const [now, status] = await Promise.all([head(), git(place, ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignore-submodules=all'])])
    return now !== commit || status.length > 0
  }

  /** The same work on top of another commit. Null when both changed the same file in different ways. */
  async function onto(base: string, draft: Draft, name: string, message = 'Work in progress'): Promise<string | null> {
    if (draft.base === base) return draft.commit
    const [old, work, current] = await Promise.all([tree(draft.base), tree(draft.commit), tree(base)])
    const changed = differences(old, work)
    const isIn = (path: string, tree: Tree) => tree.get(path)?.hash === current.get(path)?.hash
    if (changed.some((path) => !isIn(path, old) && !isIn(path, work))) return null
    return write({ parent: base, files: new Map(changed.map((path) => [path, work.get(path) ?? null])), message, name })
  }

  /**
   * Puts a commit into a new folder with a Git of its own: no remote, no shared objects, no path to the project.
   * With `head`, the files are those of `commit`, and Git shows them as changes since `head`.
   */
  async function copyTo(target: string, commit: string, { history, head }: { history: number | null; head?: string }): Promise<void> {
    const copy = { outside: folder, gitDir: join(target, '.git'), workTree: target }
    await git({ outside: folder }, ['init', '--quiet', '--template=', '--object-format=sha1', '-b', 'main', target])
    // The other side reads the project's settings. Not even an old Git may fetch there what a partial clone lacks.
    const other = '--upload-pack=GIT_ALLOW_PROTOCOL=none git-upload-pack'
    await git(copy, ['fetch', '--quiet', '--no-tags', other, ...(history ? [`--depth=${history}`] : []), folder, commit, ...(head ? [head] : [])], { mayCopy: true, signal })
    await git(copy, ['checkout', '--quiet', '-B', 'main', commit], { signal })
    if (head) await git(copy, ['reset', '--quiet', '--mixed', head], { signal })
    await Promise.all(['FETCH_HEAD', 'ORIG_HEAD', 'logs'].map((name) => rm(join(copy.gitDir, name), { recursive: true, force: true })))
  }

  /** What changed between two commits, as text for a packet. */
  async function difference(from: string, to: string): Promise<string> {
    return (await git(place, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', from, to], { signal })).toString('utf8')
  }

  async function forgetDrafts(): Promise<void> {
    const names = (await gitLine(inside, ['for-each-ref', '--format=%(refname)', 'refs/studio/'])).split('\n').filter(Boolean)
    if (names.length > 0) await git(inside, ['update-ref', '--stdin'], { input: names.map((name) => `delete ${name}\n`).join('') })
  }

  return { folder, place, create, tree, read, write, squash, parentOf, messageOf, head, differsFrom, onto, copyTo, difference, forgetDrafts }
}

/** The paths that two commits don't have in common. */
export function differences(a: Tree, b: Tree): string[] {
  const paths = new Set([...a.keys(), ...b.keys()])
  return [...paths].filter((path) => a.get(path)?.hash !== b.get(path)?.hash || a.get(path)?.mode !== b.get(path)?.mode)
}

function data(content: Buffer): (string | Buffer)[] {
  return [`data ${content.length}\n`, content, '\n']
}

function quoted(path: string): string {
  return `"${path.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`
}
