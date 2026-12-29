import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pretendHome } from './fixture.ts'
import { assertStopped } from './helpers.ts'

test('a job ends when Studio is killed', async (t) => {
  const { policy, copy } = pretendHome(t)
  // The loop has left its parent and its group, as a server does that an agent has started.
  const loop = `require('node:child_process').spawn('sh', ['-c', 'while :; do echo x >> beat; sleep 0.1; done'], { detached: true, stdio: 'ignore' }); setInterval(() => {}, 1000)`
  const studio = spawn(process.execPath, ['--input-type=module', '-e', `
    import { openBoundary } from ${JSON.stringify(resolve(import.meta.dirname, '../src/index.ts'))}
    const boundary = await openBoundary(${JSON.stringify(policy)})
    await boundary.start([process.execPath, '-e', ${JSON.stringify(loop)}], {})`], { stdio: 'inherit' })
  t.after(() => studio.kill('SIGKILL'))
  const beat = join(copy, 'beat')
  await t.waitFor(() => assert.ok(existsSync(beat), 'the loop never started'), { timeout: 20_000 })
  studio.kill('SIGKILL')
  await t.waitFor(() => assertStopped(beat), { timeout: 15_000 })
})
