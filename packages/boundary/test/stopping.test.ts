import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { pretendHome } from './fixture.ts'
import { assertStopped } from './helpers.ts'

const LOOP = 'while :; do echo x >> beat; sleep 0.1; done'
const LEAVE_GROUP = `
  require('node:child_process').spawn('sh', ['-c', ${JSON.stringify(`(${LOOP}) &`)}], { detached: true, stdio: 'ignore' })
  setInterval(() => {}, 1000)`

/** Starts a command that keeps adding to `beat`, and returns once it is running. */
async function startBeating(t: TestContext, command: string[], appName?: string) {
  const { copy, open } = pretendHome(t, appName)
  const boundary = await open()
  const child = await boundary.start(command, {})
  const beat = join(copy, 'beat')
  await t.waitFor(() => assert.ok(existsSync(beat), 'the background loop never started'), { timeout: 10_000 })
  return { boundary, child, beat }
}

test('stop ends background processes too', async (t) => {
  const { child, beat } = await startBeating(t, ['sh', '-c', `(${LOOP}) & wait`])
  await child.stop()
  await assertStopped(beat)
})

test('stop ends a server that moved to its own process group', async (t) => {
  const { child, beat } = await startBeating(t, [process.execPath, '-e', LEAVE_GROUP])
  await child.stop()
  await assertStopped(beat)
})

test('stop finds leftovers in a folder with accented letters', async (t) => {
  const { child, beat } = await startBeating(t, [process.execPath, '-e', LEAVE_GROUP], 'café ünï')
  await child.stop()
  await assertStopped(beat)
})

test('a process that ignores a polite stop is still stopped within 7 seconds', async (t) => {
  const { child, beat } = await startBeating(t, ['sh', '-c', `trap "" TERM; ${LOOP}`])
  const started = performance.now()
  await child.stop()
  assert.ok(performance.now() - started < 7000)
  await assertStopped(beat)
})

test('closing stops what is still running', async (t) => {
  const { boundary, beat } = await startBeating(t, ['sh', '-c', LOOP])
  await boundary.close()
  await assertStopped(beat)
})

test('closing while a program is starting leaves nothing running', async (t) => {
  const { copy, open } = pretendHome(t)
  const boundary = await open()
  const starting = boundary.start(['sh', '-c', LOOP], {}).catch(() => {})
  await boundary.close()
  await starting
  await wait(300)
  await assertStopped(join(copy, 'beat'))
})

test("stop leaves the user's own programs in the same folder alone", async (t) => {
  const { copy, open } = pretendHome(t)
  const own = (command: string, args: string[], cwd: string) => {
    const program = spawn(command, args, { cwd, stdio: 'ignore', detached: true })
    t.after(() => program.kill('SIGKILL'))
    return program
  }
  const editor = own('sleep', ['60'], copy) // Has no terminal, but started before the job.
  await wait(1100) // Start times are whole seconds.
  const child = await (await open()).start(['true'], {})
  // Opened later, in a terminal, which `script` makes on macOS. Linux only stops what is in the sandbox.
  const terminal = process.platform === 'darwin'
    ? own('script', ['-q', '/dev/null', 'sh', '-c', 'cd "$1" && exec sleep 60', 'sh', copy], '/')
    : own('sleep', ['60'], copy)
  await wait(300)
  await child.stop()
  await wait(300)
  assert.deepEqual([editor.exitCode ?? editor.signalCode, terminal.exitCode ?? terminal.signalCode], [null, null])
})
