import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { runConfined } from '../src/index.ts'
import { pretendHome } from './fixture.ts'
import { assertStopped } from './helpers.ts'

const LOOP = 'while :; do echo x >> beat; sleep 0.1; done'
const running = (t: TestContext, beat: string) => t.waitFor(() => assert.ok(existsSync(beat), 'it never started'), { timeout: 15_000 })

/** The process that `startHelper` started last. */
async function helper(): Promise<number> {
  const { stdout } = await promisify(execFile)('ps', ['-axo', 'pid=,ppid=,command='])
  const own = stdout.split('\n').map((line) => line.trim().split(/\s+/)).filter(([, parent, ...command]) => Number(parent) === process.pid && command.join(' ').endsWith('helper.ts'))
  return Number(own.at(-1)![0])
}

test('a job ends when its helper is killed', async (t) => {
  const { policy, copy } = pretendHome(t)
  const result = runConfined(policy, ['sh', '-c', `(${LOOP}) & wait`])
  result.catch(() => {})
  await running(t, join(copy, 'beat'))
  const pid = await helper()
  process.kill(pid, 'SIGKILL')
  await assert.rejects(result, /helper stopped unexpectedly/)
  await assertStopped(join(copy, 'beat'))
  await t.waitFor(() => assert.throws(() => process.kill(-pid, 0), /ESRCH/, 'something that the helper started is still running'))
})

test('a job that is only starting ends when its helper is killed', { skip: process.platform !== 'darwin' && 'only macOS takes long to start one' }, async (t) => {
  const { policy, copy } = pretendHome(t)
  const result = runConfined({ ...policy, ownServers: true }, ['sh', '-c', `(${LOOP}) & wait`]) // Its rules take seconds to read.
  result.catch(() => {})
  const pid = await helper()
  const starting = await t.waitFor(async () => {
    const { stdout } = await promisify(execFile)('ps', ['-axo', 'pid=,ppid=,comm='])
    return Number(new RegExp(`^ *(\\d+) +${pid} .*sandbox-exec$`, 'm').exec(stdout)![1])
  }, { timeout: 15_000 })
  process.kill(pid, 'SIGKILL')
  await assert.rejects(result, /helper stopped unexpectedly/)
  await t.waitFor(() => assert.throws(() => process.kill(starting, 0), /ESRCH/))
  assert.ok(!existsSync(join(copy, 'beat')))
})

test('the time limit counts when the helper hangs', { timeout: 60_000 }, async (t) => {
  const { policy, copy } = pretendHome(t)
  const result = runConfined(policy, ['sh', '-c', LOOP], { timeLimitMs: 2000 })
  await running(t, join(copy, 'beat'))
  const pid = await helper()
  t.after(() => { try { process.kill(pid, 'SIGCONT') } catch {} }) // Or it would stay when this test fails.
  process.kill(pid, 'SIGSTOP')
  const { code, timedOut } = await result
  assert.deepEqual([code, timedOut], [null, true])
  await assertStopped(join(copy, 'beat'))
})

test("a helper that can't start is an error and nothing worse", async (t) => {
  const { policy } = pretendHome(t)
  const script = `
    import { closeSync, openSync } from 'node:fs'
    import { runConfined } from ${JSON.stringify(resolve(import.meta.dirname, '../src/index.ts'))}
    console.log('ready')
    try { for (;;) openSync('/dev/null') } catch {}
    closeSync(200)
    await runConfined(JSON.parse(process.argv[1]), ['true']).catch(({ code }) => console.log(code))
    console.log('still here')`
  const { stdout } = await promisify(execFile)('sh', ['-c', 'ulimit -n 256; exec "$@"', 'sh', process.execPath, '--input-type=module', '-e', script, JSON.stringify(policy)])
  assert.equal(stdout, 'ready\nEMFILE\nstill here\n')
})
