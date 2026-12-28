import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import type { TestContext } from 'node:test'
import { openBoundary, type Boundary, type Policy } from '../src/index.ts'

/** A pretend home folder in the temp folder, so tests never touch the real one. */
export function pretendHome(t: TestContext, appName = "it's a [test] app") {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-boundary-')))
  const home = join(root, 'home')
  const copy = join(home, appName)
  const agentHome = join(home, '.studio', 'agents', 'fake')
  const tempDir = join(root, 'temp')
  const outside = join(root, 'outside')
  for (const path of [join(copy, '.git'), agentHome, tempDir, outside]) mkdirSync(path, { recursive: true })
  writeFileSync(join(copy, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  writeFileSync(join(home, 'secret.txt'), 'top secret\n')
  const policy: Policy = { workingCopy: copy, agentHome, tempDir, readable: [], hosts: [], localPorts: [], privateRoots: [home] }

  let opened: Boundary | undefined
  t.after(async () => {
    await opened?.close()
    rmSync(root, { recursive: true, force: true })
  })
  const open = async () => (opened ??= await openBoundary(policy))
  const run = async (command: string[], env: Record<string, string> = {}) => {
    const boundary = await open()
    const child = await boundary.start(command, env)
    const [stdout, stderr, { code }] = await Promise.all([text(child.stdout), text(child.stderr), child.exited])
    return { code, stdout, stderr, refusals: boundary.refusals() }
  }
  return { home, copy, agentHome, tempDir, outside, policy, open, run }
}
