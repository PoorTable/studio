import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { assertStopped } from '../../boundary/test/helpers.ts'
import { computer, DEEPSEEK, fakeAgent, KEY } from './fixture.ts'

const { studioFolders } = ownTempFolder()

test('Ctrl+C leaves nothing behind', async (t) => {
  const loop = 'while :; do echo x >> "$HOME/beat"; sleep 0.1; done'
  const { start, home } = computer(t, fakeAgent('opencode', [{ run: ['sh', '-c', `(${loop}) >/dev/null 2>&1 &`] }, { waitForCancel: true }]))
  const child = start([...DEEPSEEK, '--yes'], KEY)
  const exited = new Promise<number | null>((done) => child.on('exit', done))
  const beat = join(home, 'agents', 'deepseek', 'beat')
  // This agent's rules alone take macOS five seconds, and far longer while every other test runs too.
  const asked = performance.now()
  await t.waitFor(() => assert.ok(existsSync(beat), 'the agent never started'), { timeout: 60_000 })
  t.diagnostic(`the agent started after ${Math.round(performance.now() - asked)} ms`)
  assert.notDeepEqual(studioFolders(), [])

  const pressed = performance.now()
  child.kill('SIGINT')
  assert.equal(await exited, 130)
  const took = performance.now() - pressed
  assert.ok(took < 4000, `took ${Math.round(took)} ms, though the agent stopped at once`)
  await assertStopped(beat)
  assert.deepEqual(studioFolders(), [])
  assert.ok(!existsSync(join(home, 'doctor', 'deepseek.json')), 'an interrupted run is not a result')
})

test('stops cleanly when nobody reads the output any more, as with `| head`', { timeout: 20_000 }, async (t) => {
  const { start } = computer(t, fakeAgent('codex-acp', { 'answer.txt': [{ hang: true }] }))
  const child = start(['doctor', 'chatgpt', '--yes'])
  t.after(() => child.kill())
  const exited = new Promise<number | null>((done) => child.on('exit', done))
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { errors += chunk })
  child.stdout.once('data', () => child.stdout.destroy())
  assert.equal(await exited, 130)
  assert.doesNotMatch(errors, /EPIPE|\n {4}at /)
  assert.deepEqual(studioFolders(), [])
})

test('an unexpected error still cleans up before it is shown', () => {
  const script = `
    import { untilInterrupted } from '${resolve(import.meta.dirname, '../src/interrupt.ts')}'
    import { setTimeout as wait } from 'node:timers/promises'
    await untilInterrupted(async (signal) => {
      setTimeout(() => { throw new Error('boom') }, 10)
      Promise.reject(new Error('second'))
      await new Promise((done) => signal.addEventListener('abort', done))
      await wait(50)
      console.log('cleaned up')
    }).catch((error) => { console.log('then: ' + error.message) })`
  const { stdout, stderr, status } = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 10_000 })
  assert.equal(stdout, 'cleaned up\nthen: second\n', stderr)
  assert.equal(status, 0)
})
