// Reads what an agent or generated code left behind. Studio itself isn't confined, so nothing here
// follows a link, waits for a pipe or lets Git look at a folder that something else could write to.
import { createHash } from 'node:crypto'
import { constants, type Dirent } from 'node:fs'
import { chmod, lstat, mkdir, open, readdir, readFile, readlink, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { git, parts } from './git.ts'
import type { Files, Repository, Tree } from './repository.ts'

const LARGEST_FILE = 10 * 1024 * 1024
const MOST_FILES = 20_000
const MOST_CHANGES = 1_000
/** All changed files together. A part of a website takes far less, and all of it is held in memory. */
const MOST_BYTES = 50 * 1024 * 1024

/** Folders where Studio and the project's tools keep their own files. */
const SKIPPED = ['node_modules', '.studio']

export type Read = { bytes: Buffer; problem?: undefined; missing?: undefined } | { bytes?: undefined; problem: string; missing: boolean }

/** Reads one ordinary file inside `folder`, which has to be a real path. */
export async function readPlain(folder: string, path: string, limit: number): Promise<Read> {
  const no = (problem: string, missing = false): Read => ({ problem: `${shown(path)} ${problem}`, missing })
  if (isAbsolute(path) || normalize(path).split('/').includes('..')) return no('is outside the folder.')
  const file = join(folder, path)
  try {
    if ((await realpath(dirname(file))) !== dirname(file)) return no('is behind a link.')
    await using handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = await handle.stat()
    if (!stat.isFile()) return no("isn't an ordinary file.")
    if (stat.nlink > 1) return no('is a second name of another file.')
    if (stat.size > limit) return no(`is larger than ${Math.ceil(limit / 1024)} KB.`)
    return { bytes: await handle.readFile() }
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'ENOENT' || code === 'ENOTDIR') return no('is missing.', true)
    return no(code === 'ELOOP' ? 'is a link.' : "can't be read.")
  }
}

export interface Result {
  files: Files
  /** With any problem, the whole result is unusable. */
  problems: string[]
  /** Reading was given up, so `files` is empty and says nothing about what is there. */
  isTooMuch: boolean
}

/** What changed in `copy` since `base`. */
export async function readResult(repository: Repository, base: string, copy: string, rules: string): Promise<Result> {
  const before = await repository.tree(base)
  const folders = foldersOf(before)
  const isIgnored = await ignoring(repository, base, before, rules)
  const files: Files = new Map()
  const problems: string[] = []
  const seen = new Set<string>()
  const tooMuch = (what: string): Result => ({ files: new Map(), problems: [`${what} Leave only what belongs to the project.`], isTooMuch: true })
  let [count, bytesChanged] = [0, 0]

  for (let level = ['']; level.length > 0;) {
    const found: { path: string; entry: Dirent }[] = []
    for (const folder of level) {
      const entries = await readdir(join(copy, folder), { withFileTypes: true }).catch(() => null)
      if (!entries) problems.push(`${shown(folder)} can't be read. Remove it.`)
      for (const entry of entries ?? []) {
        if (SKIPPED.includes(entry.name) || (folder === '' && entry.name === '.git')) continue
        found.push({ path: folder ? `${folder}/${entry.name}` : entry.name, entry })
      }
    }
    count += found.length
    if (count > MOST_FILES) return tooMuch(`There are more than ${MOST_FILES} files.`)
    const unknown = found.filter(({ path }) => !before.has(path) && !folders.has(path))
    const ignored = await isIgnored(unknown.map(({ path, entry }) => ({ path, isFolder: entry.isDirectory() })))

    level = []
    for (const { path, entry } of found) {
      if (ignored.has(path)) continue
      seen.add(path)
      const known = before.get(path)
      const problem = known ? null : nameProblem(entry.name)
      if (problem) problems.push(`${shown(path)} ${problem}`)
      else if (known?.mode === SUBMODULE) continue
      else if (entry.isDirectory()) level.push(path)
      else if (entry.isSymbolicLink()) {
        const isTheUsers = known?.mode === LINK && blobHash(Buffer.from(await readlink(join(copy, path)))) === known.hash
        if (!isTheUsers) problems.push(`${shown(path)} is a link. Put an ordinary file there, or nothing.`)
      } else {
        const { bytes, problem } = await readPlain(copy, path, LARGEST_FILE)
        if (problem) problems.push(problem)
        else if (blobHash(bytes!) !== known?.hash) {
          files.set(path, bytes!)
          bytesChanged += bytes!.length
          if (bytesChanged > MOST_BYTES) return tooMuch(`The new and changed files hold more than ${MOST_BYTES / 1024 / 1024} MB together.`)
        }
      }
    }
  }
  for (const path of before.keys()) if (!seen.has(path)) files.set(path, null)
  const twice = sameOnSomeComputers([...seen])
  if (twice) problems.push(`${shown(twice)} differs from another name only in capital letters. Rename one of them.`)
  if (files.size > MOST_CHANGES) problems.push(`${files.size} files changed, which is far more than one part needs.`)
  return { files, problems, isTooMuch: false }
}

/** Every file of a folder that only Studio's own code has written to. */
export async function readOwn(folder: string): Promise<Files> {
  const files: Files = new Map()
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const path = relative(folder, join(entry.parentPath, entry.name))
    if (entry.isFile() && !SKIPPED.includes(path.split(sep)[0]!)) files.set(path.split(sep).join('/'), await readFile(join(folder, path)))
  }
  return files
}

const LINK = '120000'
const SUBMODULE = '160000'

function foldersOf(tree: Tree): Set<string> {
  const folders = new Set<string>()
  for (const path of tree.keys()) for (let above = dirname(path); above !== '.'; above = dirname(above)) folders.add(above)
  return folders
}

/** Asks Git which paths the project ignores, with the rules of `base` in a folder of Studio's own. */
async function ignoring(repository: Repository, base: string, tree: Tree, rules: string) {
  await mkdir(rules, { recursive: true })
  for (const path of tree.keys()) {
    if (basename(path) !== '.gitignore') continue
    await mkdir(dirname(join(rules, path)), { recursive: true })
    await writeFile(join(rules, path), (await repository.read(base, path)) ?? '')
  }
  return async (paths: { path: string; isFolder: boolean }[]): Promise<Set<string>> => {
    // A name that Git can't take is refused later. It never gets near a real path here.
    const usable = paths.filter(({ path }) => nameProblem(basename(path)) === null)
    if (usable.length === 0) return new Set()
    // A rule such as `.next/` is only about folders, so Git has to see one.
    for (const { path, isFolder } of usable) if (isFolder) await mkdir(join(rules, path), { recursive: true })
    const input = usable.map(({ path }) => path).join('\0')
    const place = { ...repository.place, workTree: rules }
    return new Set(parts(await git(place, ['check-ignore', '-z', '--no-index', '--stdin'], { input, allow: [1] })))
  }
}

// Characters that some file systems leave out of names, so `.g\u200cit` opens `.git`.
const UNSEEN = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu

function nameProblem(name: string): string | null {
  if (/[\p{Cc}\\\ufffd]/u.test(name)) return 'has a name with unusual characters. Rename it.'
  const plain = name.replace(UNSEEN, '').replace(/[. ]+$/, '').toLowerCase()
  if (plain !== name.toLowerCase() && plain.startsWith('.git')) return "changes how Git works, which no part may do. Remove it."
  return /^(\.git(?!keep$)|git~\d)/.test(plain) ? 'changes how Git works, which no part may do. Remove it.' : null
}

/** macOS and Windows treat `Button.tsx` and `button.tsx` as one file. */
function sameOnSomeComputers(paths: string[]): string | undefined {
  const known = new Set<string>()
  return paths.find((path) => {
    const plain = path.normalize('NFC').toLowerCase()
    return known.size === known.add(plain).size
  })
}

/** How Git names content. */
export function blobHash(bytes: Buffer): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

/** Safe to print: an agent chose this text. */
export function shown(text: string): string {
  return text.replace(/\p{Cc}/gu, '?').slice(0, 300)
}

/** Removes a folder of Studio's own that something else could write to, also when that closed parts of it. */
export async function removeFolder(folder: string): Promise<void> {
  try {
    await rm(folder, { recursive: true, force: true, maxRetries: 2 })
  } catch {
    await openUp(folder)
    await rm(folder, { recursive: true, force: true, maxRetries: 2 }).catch(() => {}) // The next start tries again.
  }
}

async function openUp(folder: string): Promise<void> {
  if (!(await lstat(folder).catch(() => null))?.isDirectory()) return
  await chmod(folder, 0o700).catch(() => {})
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory()) await openUp(join(folder, entry.name))
  }
}
