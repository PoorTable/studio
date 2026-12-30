// The project's folder and its branch, where the user works as well. Nothing of theirs may get lost here.
import { existsSync } from 'node:fs'
import { link, mkdir, readFile, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { git, GitError, gitLine, parts, type GitOptions } from './git.ts'
import { blobHash, readPlain, shown } from './leftovers.ts'
import { differences, type Core, type Tree } from './repository.ts'
import { looksSecret } from './secrets.ts'

/** Big enough for any file of a website. */
const FILE_LIMIT = 100 * 1024 * 1024

/** The user may commit at any moment. Whoever does it this often in a row is a program. */
const MOST_TRIES = 5

const UNFINISHED = { MERGE_HEAD: 'merge', CHERRY_PICK_HEAD: 'cherry-pick', REVERT_HEAD: 'revert', 'rebase-merge': 'rebase', 'rebase-apply': 'rebase' }

export function openBranch({ folder, place, tree, head, onto, messageOf }: Core, signal?: AbortSignal) {
  /** The commit that the user is on. Stops where new work could get lost. */
  async function current(): Promise<string | null> {
    for (const [file, what] of Object.entries(UNFINISHED)) {
      if (existsSync(join(place.gitDir, file))) throw new GitError(`The project in ${folder} is in the middle of a ${what}. Finish it, then continue.`)
    }
    const [now, branch] = [await head(), await gitLine(place, ['symbolic-ref', '--quiet', 'HEAD'], { allow: [1] })]
    if (branch === '') throw new GitError(`The project in ${folder} isn't on a branch, so new work there could get lost. Give it one with “git switch -c my-work”, or go back to another, then continue.`)
    return now
  }

  async function holds(now: string | null, commit: string): Promise<boolean> {
    return now !== null && (await gitLine(place, ['rev-list', '--max-count=1', commit, `^${now}`])) === ''
  }

  async function isGone(last: string): Promise<GitError> {
    const names = (await gitLine(place, ['for-each-ref', '--format=%(refname:lstrip=2)', `--contains=${last}`, 'refs/heads'])).split('\n')
    const branch = names.find((name) => /^[\w./-]+$/.test(name))
    const hash = last.slice(0, 10)
    return new GitError(branch
      ? `The branch that you're on in ${folder} doesn't hold the work that Studio saved last (${hash}). That is on “${branch}”. Go back to it with “git switch ${branch}”, then continue.`
      : `The history of ${folder} no longer holds the work that Studio saved last (${hash}). Bring it back, for example with “git merge ${hash}”, then continue.`)
  }

  /**
   * Brings the folder and the branch from `known`, the last commit that Studio saw there, to `commit`. If the
   * user has committed since, their commit stays and the work goes on top. Returns where the branch is then.
   * Can be cut off anywhere and repeated.
   */
  async function moveTo(commit: string, known: string | null): Promise<string> {
    for (let tries = 1; tries <= MOST_TRIES; tries++) {
      const now = await current()
      if (now === commit || (now !== known && await holds(now, commit))) return now!
      if (known === null && now !== null) throw new GitError(`${folder} holds commits already, and Studio wants to start a new project there. Move them away, then continue.`)
      if (now !== known && !(await holds(now, known!))) throw await isGone(known!)
      const target = now === known ? commit : await onto(now!, { base: known!, commit }, 'joined', await messageOf(commit))
      if (!target) throw new GitError(`You and Studio changed the same files at the same time. Your version is in ${folder}, and Studio's is saved as ${commit.slice(0, 10)}:\n${(await clashes(now!, known!, commit)).join('\n')}\nBring both together with “git merge ${commit.slice(0, 10)}”, then continue.`)
      const [before, after] = [now ? await tree(now) : new Map() as Tree, await tree(target)]
      if (now !== null && differences(before, after).length === 0) return now // The user's commit holds all of it.
      await replace(before, after, target)
      if (await advance(target, now)) return target
    }
    throw new GitError(`Something keeps making commits in ${folder}. Stop it, then continue.`)
  }

  async function clashes(now: string, known: string, commit: string): Promise<string[]> {
    const [mine, old, work] = await Promise.all([tree(now), tree(known), tree(commit)])
    return differences(old, work).filter((path) => mine.get(path)?.hash !== old.get(path)?.hash && mine.get(path)?.hash !== work.get(path)?.hash).slice(0, 10).map((path) => `- ${shown(path)}`)
  }

  /** Moves the branch only if it's still where it was. */
  async function advance(to: string, from: string | null): Promise<boolean> {
    try {
      await git(place, ['update-ref', '-m', 'studio', 'HEAD', to, from ?? '0'.repeat(40)])
      return true
    } catch (error) {
      if ((await head()) !== from) return false
      throw error
    }
  }

  /** Changes the files in the folder. Each may be as before or as after already. Anything else is the user's. */
  async function replace(before: Tree, after: Tree, commit: string): Promise<void> {
    const changed = differences(before, after)
    // Some computers take `Button.tsx` and `button.tsx` for the same file.
    const known = new Map<string, Set<string>>()
    for (const path of changed) {
      const hashes = known.get(path.toLowerCase()) ?? new Set()
      for (const { hash } of [before.get(path), after.get(path)].filter((each) => each !== undefined)) hashes.add(hash)
      known.set(path.toLowerCase(), hashes)
    }
    const isKnown = (path: string, hash: string) => known.get(path.toLowerCase())?.has(hash) ?? false
    const isTheirs = (path: string) => new GitError(`You changed ${shown(path)} while Studio worked on the same file. Your version is still there, and Studio's is saved as ${commit.slice(0, 10)}. Undo your change, or commit it and bring both together with “git merge ${commit.slice(0, 10)}”. Then continue.`)

    /** Also when only the line ends differ, because the project's own rules say how Git writes them. */
    const isExpected = async (where: string, name: string, path = name) => {
      const { bytes, missing } = await readPlain(where, name, FILE_LIMIT)
      if (!bytes) return missing
      return isKnown(path, blobHash(bytes)) || isKnown(path, await gitLine(place, ['hash-object', `--path=${path}`, '--stdin'], { input: bytes }))
    }
    const prepared = new Map(parts(await git(place, ['ls-files', '--stage', '-z'])).map((line) => [line.slice(line.indexOf('\t') + 1), line.split(' ')[1]!]))
    await bringBack(isKnown)
    for (const path of changed) {
      if (!(await isExpected(folder, path)) || (prepared.has(path) && !isKnown(path, prepared.get(path)!))) throw isTheirs(path)
    }

    // In Git's own folder, which is on the same disk and can't be a link that a project brought.
    const ready = join(place.gitDir, 'studio-next')
    await rm(ready, { recursive: true, force: true })
    await mkdir(join(ready, 'files'), { recursive: true })
    try {
      const [gone, written] = [changed.filter((path) => !after.has(path)), changed.filter((path) => after.has(path))]
      const index = join(ready, 'index')
      await git(place, ['read-tree', commit], { index })
      if (written.length > 0) await git(place, ['checkout-index', `--prefix=${join(ready, 'files')}/`, '-z', '--stdin'], { index, input: written.join('\0') })
      // Only these files, so that whatever else the user has prepared for their next commit stays. Gone ones first, because a folder may take the place of a file.
      const lines = [...gone.map((path) => `0 ${'0'.repeat(40)}\t${path}`), ...written.map((path) => `${after.get(path)!.mode} ${after.get(path)!.hash}\t${path}`)]
      await changeIndex(['update-index', '-z', '--index-info'], { input: lines.map((line) => `${line}\0`).join('') })
      for (const path of [...gone, ...written]) {
        const target = join(folder, path)
        // Taken away first and looked at then, so that even an edit from the last moment is found.
        const aside = join(ready, 'aside')
        await writeFile(join(ready, 'aside-from'), path)
        await rename(target, aside).catch(ignoreMissing)
        if (!(await isExpected(ready, 'aside', path))) {
          await giveBack(aside, target)
          throw isTheirs(path)
        }
        await rm(aside, { force: true })
        if (!after.has(path)) await removeEmptyFolders(folder, path)
        else {
          await mkdir(dirname(target), { recursive: true })
          if (!(await put(join(ready, 'files', path), target))) throw isTheirs(path)
        }
      }
      await git(place, ['update-index', '-q', '--refresh'], { allow: [1] }).catch(() => {}) // Only saves the user's next command some time.
    } finally {
      await rm(ready, { recursive: true, force: true })
    }
  }

  /** When Studio was cut off right after it took a file away, and that held an edit from the last moment, it goes back. */
  async function bringBack(isKnown: (path: string, hash: string) => boolean): Promise<void> {
    const ready = join(place.gitDir, 'studio-next')
    const path = await readFile(join(ready, 'aside-from'), 'utf8').catch(() => null)
    const { bytes } = await readPlain(ready, 'aside', FILE_LIMIT)
    if (path === null || !bytes || isKnown(path, blobHash(bytes))) return
    await mkdir(dirname(join(folder, path)), { recursive: true })
    await giveBack(join(ready, 'aside'), join(folder, path))
  }

  /** The commit that holds the user's own changes since `last`, or null when there are none. Commits what isn't yet. */
  async function changedByUser(last: string): Promise<string | null> {
    for (let tries = 1; tries <= MOST_TRIES; tries++) {
      let now = await current()
      if (now !== last && !(await holds(now, last))) throw await isGone(last)
      let theirs = now === last ? null : now
      const open = parts(await git(place, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all'], { signal }))
      if (open.length === 0) return theirs
      const saved = await tree(now!)
      const secret = (paths: string[]) => paths.filter((path) => !saved.has(path) && looksSecret(path))
      assertNoSecrets(secret(open.map((line) => line.slice(3))))

      // What they prepared for a commit and changed again since would be in no commit.
      if (open.some((line) => /^[MTAC][MTD] /.test(line))) {
        const prepared = await gitLine(place, ['commit-tree', await gitLine(place, ['write-tree']), '-p', now!, '-m', 'Keep changes prepared by hand'])
        if (!(await advance(prepared, now))) continue
        theirs = now = prepared
      }
      await changeIndex(['add', '--all', '--', '.'], { signal })
      const files = await gitLine(place, ['write-tree'])
      const late = secret([...(await tree(files)).keys()])
      if (late.length > 0) await changeIndex(['update-index', '--force-remove', '-z', '--stdin'], { input: late.join('\0') })
      assertNoSecrets(late)
      if (differences(saved, await tree(files)).length === 0) return theirs
      const commit = await gitLine(place, ['commit-tree', files, '-p', now!, '-m', 'Keep changes made by hand'])
      if (await advance(commit, now)) return commit
    }
    throw new GitError(`Something keeps making commits in ${folder}. Stop it, then continue.`)
  }

  function assertNoSecrets(paths: string[]): void {
    if (paths.length === 0) return
    throw new GitError(`This looks as if it holds keys or passwords: ${paths.slice(0, 10).map(shown).join(', ')}. Studio hasn't saved it, because AI models read what is saved in the project. Move it out of ${folder} or add it to .gitignore, then continue. If nothing in it is secret, commit it yourself.`)
  }

  /** The list of prepared files belongs to the user as well, and only one Git at a time can change it. */
  async function changeIndex(args: string[], options: GitOptions): Promise<void> {
    try {
      await git(place, args, options)
    } catch (error) {
      if (!/index\.lock/.test((error as Error).message)) throw error
      throw new GitError(`Another Git command is at work in ${folder}, or one was cut off. Wait until it has finished, or remove ${join(place.gitDir, 'index.lock')} if none is running. Then continue.`)
    }
  }

  return { moveTo, changedByUser }
}

/** Moves a file to a place where nothing is. False when something is there by now. */
async function put(from: string, to: string): Promise<boolean> {
  try {
    await link(from, to)
    await unlink(from)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    await rename(from, to) // Not every disk can give a file two names.
  }
  return true
}

/** Puts the user's file where it was, or next to it when they have saved another one there by now. */
async function giveBack(from: string, to: string): Promise<void> {
  for (let number = 0; !(await put(from, number === 0 ? to : `${to}.yours-${number}`)); number++);
}

function ignoreMissing(error: NodeJS.ErrnoException): void {
  if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
}

async function removeEmptyFolders(folder: string, path: string): Promise<void> {
  for (let above = dirname(path); above !== '.'; above = dirname(above)) {
    try {
      await rmdir(join(folder, above))
    } catch {
      return // It holds something else.
    }
  }
}
