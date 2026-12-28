import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { runJob, type Job, type Launch } from '../src/index.ts'
import type { Step } from './fake-agent.ts'

const repository = resolve(import.meta.dirname, '../../..')
export const FAKE_AGENT = [process.execPath, join(import.meta.dirname, 'fake-agent.ts')]

export function fakeJobs(t: TestContext) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-agents-')))
  const copy = join(root, 'copy')
  const outside = join(root, 'outside')
  const agentHome = join(root, 'agent')
  for (const path of [copy, outside, agentHome]) mkdirSync(path)
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const job = (script: Step[], { env, ...changes }: Partial<Job & Launch> = {}) => {
    const all: Job & Launch = {
      workingCopy: copy, prompt: 'go', timeLimitMs: 20_000, allowPackages: false,
      command: FAKE_AGENT, readable: [repository], hosts: [], localPorts: [], agentHome, secrets: [],
      env: { FAKE_SCRIPT: JSON.stringify(script), ...env },
      ...changes,
    }
    return runJob(all, all)
  }
  return { copy, outside, agentHome, job }
}
