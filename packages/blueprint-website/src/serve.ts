import { serveConfined, type Refusal } from '@studio/boundary'
import type { RunningSite } from '@studio/project'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { openWorkspace } from './workspace.ts'

const NEXT = 'node_modules/next/dist/bin/next'
/** The limits on macOS close the service that tells programs about changed files, so Next.js has to look for itself. */
const POLL_MS = '1000'
/** The starter's `next.config.ts` lets pages on this computer show the site in a frame when it sees STUDIO_PREVIEW. */
const ENV = { NEXT_TELEMETRY_DISABLED: '1', STUDIO_PREVIEW: '1', WATCHPACK_POLLING: POLL_MS }
const READY_WITHIN_MS = { dev: 60_000, built: 5 * 60_000 }

/** Runs a project's website for this computer's browser. It gets no key, no internet and none of the user's files. */
export async function serve(folder: string, mode: 'dev' | 'built', signal?: AbortSignal): Promise<RunningSite & { refusals(): Refusal[] }> {
  const { folder: own, remove } = await openWorkspace()
  try {
    const [agentHome, tempDir] = [join(own, 'home'), join(own, 'temp')]
    await Promise.all([mkdir(agentHome), mkdir(tempDir)])
    const next = (command: string, port: number) => `${command} --hostname 127.0.0.1 --port ${port}`
    const command = (port: number) => (mode === 'dev'
      ? ['sh', '-c', `exec node ${NEXT} ${next('dev', port)}`]
      : ['sh', '-c', `node ${NEXT} build && exec node ${NEXT} ${next('start', port)}`])
    const site = await serveConfined({ workingCopy: folder, agentHome, tempDir, readable: [], hosts: [], localPorts: [] }, command, {
      env: ENV, signal, readyWithinMs: READY_WITHIN_MS[mode],
    })
    const ended = site.ended.finally(remove)
    return { url: site.url, ended, refusals: site.refusals, stop: async () => { await site.stop(); await ended } }
  } catch (error) {
    await remove()
    throw error
  }
}
