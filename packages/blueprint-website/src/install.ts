import { runConfined } from '@studio/boundary'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { packagesIn, REGISTRY, type Listed } from './lock-file.ts'
import { folderIn, readPlain, writePlain } from './project-files.ts'
import { withWorkspace } from './workspace.ts'

const TIME_LIMIT_MS = 10 * 60_000
const PACKAGES = 'node_modules'
const LARGEST_LOCK_FILE = 5_000_000

/** One after the other, because they share npm's cache. */
let last: Promise<unknown> = Promise.resolve()

/**
 * Installs exactly what `package-lock.json` lists. No package runs a script, and npm reaches its
 * own registry and nothing else.
 */
export function install(home: string, folder: string, signal?: AbortSignal): Promise<void> {
  const job = last.then(() => installNow(home, folder, signal))
  last = job.catch(() => {})
  return job
}

async function installNow(home: string, folder: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  const [manifest, lockFile] = await Promise.all(['package.json', 'package-lock.json'].map((name) => readPlain(join(folder, name), LARGEST_LOCK_FILE)))
  const listed = packagesIn(lockFile!)
  // npm would also follow other files of a project, such as .npmrc. So it sees only these two.
  const place = await folderIn(folder, `.studio/install-${randomUUID()}`)
  try {
    await writePlain(join(place, 'package.json'), manifest!)
    await writePlain(join(place, 'package-lock.json'), lockFile!)
    await runNpm(home, place, signal)
    await assertInstalled(place, listed)
    await rm(join(folder, PACKAGES), { recursive: true, force: true })
    await mkdir(join(place, PACKAGES), { recursive: true })
    await rename(join(place, PACKAGES), join(folder, PACKAGES))
  } finally {
    await rm(place, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function runNpm(home: string, place: string, signal?: AbortSignal): Promise<void> {
  // What was downloaded once is shared. npm compares it with the fingerprints in the lock file each time.
  const cache = join(home, 'npm', 'cache')
  await mkdir(cache, { recursive: true, mode: 0o700 })
  const command = ['npm', 'ci', '--ignore-scripts', `--registry=https://${REGISTRY}/`, `--cache=${cache}`, '--include=dev', '--include=optional', '--include=peer', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error']
  const { code, timedOut, output, refusals } = await withWorkspace(async (own) => {
    // Settings in a home folder count for every install, so each one starts with an empty one.
    const ownHome = join(own, 'home')
    await mkdir(ownHome)
    return runConfined({ workingCopy: place, agentHome: cache, tempDir: own, readable: [], hosts: [`${REGISTRY}:443`], localPorts: [] }, command, { env: { HOME: ownHome }, timeLimitMs: TIME_LIMIT_MS, signal })
  })
  if (code === 0) return
  const elsewhere = [...new Set(refusals.filter(({ kind }) => kind === 'network').map(({ target }) => target))]
  if (timedOut) throw new Error(`Installing the packages took longer than ${TIME_LIMIT_MS / 60_000} minutes. Check the internet connection and try again.`)
  if (elsewhere.length > 0) throw new Error(`Packages may only come from ${REGISTRY}, and npm asked for ${elsewhere.join(', ')}. Undo the last change to the packages and try again.`)
  // npm says what's wrong first and explains its options at length afterwards.
  throw new Error(`The packages couldn't be installed. npm said:\n${output.trim().slice(0, 1000)}`)
}

/** npm can end well without having installed everything. */
export async function assertInstalled(place: string, listed: Listed[]): Promise<void> {
  const missing = (await Promise.all(listed.map(async ({ path, version, mayBeMissing }) => {
    const found = await readFile(join(place, path, 'package.json'), 'utf8').then((text) => (JSON.parse(text) as { version?: string }).version, () => undefined)
    return found === undefined ? !mayBeMissing && path : version !== undefined && found !== version && path
  }))).filter((path) => path !== false)
  if (missing.length > 0) throw new Error(`npm said that it installed everything, but ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''} from package-lock.json ${missing.length === 1 ? "isn't" : "aren't"} there. Try again.`)
}
