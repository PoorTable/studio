import assert from 'node:assert/strict'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { pretendHome } from './fixture.ts'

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
  for (let i = 0; i < 100 && !existsSync(beat); i++) await wait(50)
  assert.ok(existsSync(beat), 'the background loop never started')
  return { boundary, child, beat }
}

async function assertStopped(beat: string) {
  const size = () => (existsSync(beat) ? statSync(beat).size : 0)
  const before = size()
  await wait(500)
  assert.equal(size(), before, 'something is still running')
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
