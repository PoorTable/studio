import { runConfined } from '@studio/boundary'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { withWorkspace } from './workspace.ts'

const REGISTRY = 'registry.npmjs.org'
const TIME_LIMIT_MS = 10 * 60_000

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
  // npm keeps its cache in its home folder, so the next project installs faster.
  const agentHome = join(home, 'npm')
  await mkdir(agentHome, { recursive: true, mode: 0o700 })
  const command = ['npm', 'ci', '--ignore-scripts', `--registry=https://${REGISTRY}/`, '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error']
  const { code, timedOut, output, refusals } = await withWorkspace((tempDir) =>
    runConfined({ workingCopy: folder, agentHome, tempDir, readable: [], hosts: [`${REGISTRY}:443`], localPorts: [] }, command, { timeLimitMs: TIME_LIMIT_MS, signal }))
  if (code === 0) return
  const elsewhere = [...new Set(refusals.filter(({ kind }) => kind === 'network').map(({ target }) => target))]
  if (timedOut) throw new Error(`Installing the packages took longer than ${TIME_LIMIT_MS / 60_000} minutes. Check the internet connection and try again.`)
  if (elsewhere.length > 0) throw new Error(`Packages may only come from ${REGISTRY}, and package-lock.json asks for ${elsewhere.join(', ')}. Undo that change and try again.`)
  // npm says what's wrong first and explains its options at length afterwards.
  throw new Error(`The packages couldn't be installed. npm said:\n${output.trim().slice(0, 1000)}`)
}
