import type { Blueprint } from '@studio/project'
import { constants } from 'node:fs'
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { removeFolder } from './leftovers.ts'
import type { Repository } from './repository.ts'

export type Workshop = ReturnType<typeof openWorkshop>

export const LOCK_FILE = 'package-lock.json'
const PACKAGES = 'node_modules'

/**
 * Studio's own place for one app, outside the project. Every job, every check and every running site gets
 * a new folder here, so none can reach the project or another's folder. Installed packages are kept and cloned.
 */
export function openWorkshop(folder: string, repository: Repository, blueprint: Blueprint) {
  const store = join(folder, 'packages')
  const until = (signal: AbortSignal | undefined) => (signal ? repository.until(signal) : repository)
  let count = 0

  /** An empty folder that nothing has used before. */
  async function fresh(name: string): Promise<string> {
    const path = join(folder, `${name}-${++count}`)
    await removeFolder(path)
    await mkdir(path, { recursive: true, mode: 0o700 })
    return path
  }

  /** Files of a commit, with their own Git. `head` and `history` as in `copyTo`. `packages` names the commit whose packages it gets. */
  async function copy(name: string, commit: string, options: { history?: number | null; head?: string; packages?: string; signal?: AbortSignal } = {}): Promise<string> {
    return filled(name, async (path) => {
      await until(options.signal).copyTo(path, commit, { history: options.history === undefined ? 1 : options.history, head: options.head })
      if (options.packages) await clone(await packagesFor(options.packages, options.signal), join(path, PACKAGES))
      options.signal?.throwIfAborted()
      return path
    })
  }

  /** Nobody else knows the folder yet, so it has to go here when it can't be filled. */
  async function filled<T>(name: string, fill: (path: string) => Promise<T>): Promise<T> {
    const path = await fresh(name)
    try {
      return await fill(path)
    } catch (error) {
      await removeFolder(path)
      throw error
    }
  }

  /** The installed packages for the lock file of a commit. Installs them the first time. */
  async function packagesFor(commit: string, signal?: AbortSignal): Promise<string> {
    const installed = join(store, await keyOf(commit))
    if (await holdsSomething(installed)) return installed
    return filled('install', async (place) => {
      await until(signal).copyTo(place, commit, { history: 1 })
      await blueprint.install(place, signal)
      signal?.throwIfAborted()
      if (!(await holdsSomething(join(place, PACKAGES)))) throw new Error('Installing the packages left nothing behind. Check the internet connection and try again.')
      await removeFolder(installed)
      await mkdir(store, { recursive: true })
      await rename(join(place, PACKAGES), installed) // In one step, so a folder in the store is always complete.
      await removeFolder(place)
      return installed
    })
  }

  async function hasPackages(commit: string): Promise<boolean> {
    return holdsSomething(join(store, await keyOf(commit)))
  }

  async function keyOf(commit: string): Promise<string> {
    return (await repository.tree(commit)).get(LOCK_FILE)?.hash ?? 'none'
  }

  /** Gives the project's folder the packages of a commit, so that the user can run it. */
  async function equipProject(commit: string, signal?: AbortSignal): Promise<void> {
    const key = await keyOf(commit)
    const own = join(repository.folder, '.studio')
    const marker = join(own, 'packages')
    if ((await readFile(marker, 'utf8').catch(() => '')) === key) return
    const next = join(own, 'packages-next')
    await rm(next, { recursive: true, force: true })
    await clone(await packagesFor(commit, signal), next)
    await rm(join(repository.folder, PACKAGES), { recursive: true, force: true })
    await rename(next, join(repository.folder, PACKAGES))
    await writeFile(marker, key)
    for (const old of await readdir(store)) if (old !== key) await removeFolder(join(store, old))
  }

  /** Removes what an earlier run left, except the packages. */
  async function clear(): Promise<void> {
    for (const name of await readdir(folder).catch(() => [])) if (name !== 'packages') await removeFolder(join(folder, name))
  }

  return { fresh, copy, packagesFor, hasPackages, equipProject, clear, remove: removeFolder }
}

const holdsSomething = async (path: string) => (await readdir(path).catch(() => [])).length > 0

/** Shares the space on the disk where the system can. Links between packages stay as they are. */
async function clone(from: string, to: string): Promise<void> {
  await cp(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true })
}
