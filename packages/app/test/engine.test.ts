import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { assertStopped } from '../../boundary/test/helpers.ts'
import { computer, fakeAgent, visit } from '../../cli/test/fixture.ts'
import { startEngine, type EngineProcess } from '../src/engine-process.ts'

const { studioFolders } = ownTempFolder()
const PROGRAM = resolve(import.meta.dirname, '../src/engine.ts')
const LOOP = 'while :; do echo x >> "$HOME/beat"; sleep 0.1; done'

/** A computer where only the login shell knows the folder with the user's programs, as after a double click. */
function desktop(t: TestContext, programs: Parameters<typeof computer>[1] = {}) {
  const engines: EngineProcess[] = []
  t.after(() => Promise.all(engines.map((engine) => engine.stop()))) // Before its folders go.
  const { root, home } = computer(t, programs)
  const shell = join(root, 'shell')
  writeFileSync(shell, `#!/bin/sh\nexport PATH='${root}/bin':$PATH\neval "$2"\n`)
  chmodSync(shell, 0o755)
  const env = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, SHELL: shell, STUDIO_HOME: home, STUDIO_APPS: join(root, 'apps'),
    OPENAI_API_KEY: 'sk-test-1', NODE_OPTIONS: '--require=/no/such/file', ELECTRON_RUN_AS_NODE: '1',
  }
  const log = join(root, 'app.log')
  const start = () => {
    const addresses: string[] = []
    const ends: (string | null)[] = []
    const engine = startEngine({ node: process.execPath, program: PROGRAM, folder: root, env, log, onAddress: (url) => addresses.push(url), onEnd: (problem) => ends.push(problem) })
    engines.push(engine)
    const isOpen = () => t.waitFor(() => assert.ok(addresses[0], `${ends} ${readFileSync(log, 'utf8')}`), { timeout: 20_000 })
    return { ...engine, addresses, ends, isOpen }
  }
  return { root, home, env, log, start }
}

test('the engine tells only the window its address, finds the user\'s agents, and a stop ends their jobs', async (t) => {
  const { root, home, log, start } = desktop(t, fakeAgent('codex-acp', [{ run: ['sh', '-c', `(${LOOP}) >/dev/null 2>&1 &`] }, { waitForCancel: true }]))
  const engine = start()
  await engine.isOpen()
  const page = await visit(engine.addresses[0]!)
  assert.equal(page.status, 200)
  await t.waitFor(() => assert.equal(engine.addresses.length, 2, 'every address works once, so the window gets the next one'))
  assert.ok(!existsSync(join(home, 'address.json')))
  assert.doesNotMatch(readFileSync(log, 'utf8'), /key=/)

  assert.deepEqual(await engine.apps(), [])
  assert.equal((await page.post('/api/apps', { idea: 'A page about my cat' })).status, 201)
  assert.deepEqual(await engine.apps(), [{ id: 'about-cat', name: 'A page about my cat', folder: join(root, 'apps/about-cat'), site: null }])
  const beat = join(home, 'agents/chatgpt/beat')
  await t.waitFor(() => assert.ok(existsSync(beat), 'the agent never started'), { timeout: 20_000 })

  await engine.stop()
  assert.deepEqual(engine.ends, [null])
  await assertStopped(beat)
  assert.deepEqual(studioFolders(), [])
  assert.deepEqual(await engine.apps(), [], 'nobody waits for an engine that has ended')
})

test('when the window\'s process is killed, the engine stops by itself', async (t) => {
  const { root, home, env, log, start } = desktop(t)
  const parent = `
    import { startEngine } from ${JSON.stringify(resolve(import.meta.dirname, '../src/engine-process.ts'))}
    const engine = startEngine({ ...${JSON.stringify({ node: process.execPath, program: PROGRAM, folder: root, log })}, env: process.env, onAddress: () => console.log(engine.pid), onEnd() {} })`
  const child = spawn(process.execPath, ['--input-type=module', '-e', parent], { env: { ...env, NODE_OPTIONS: '' }, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => child.kill('SIGKILL'))
  const pid = await new Promise<number>((done) => child.stdout.setEncoding('utf8').once('data', (text: string) => done(Number(text))))
  child.kill('SIGKILL')
  await t.waitFor(() => assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }), { timeout: 10_000 })

  const next = start()
  await next.isOpen()
  assert.ok(existsSync(home))
})

test('a Studio that runs already is a plain message', async (t) => {
  const { start } = desktop(t)
  const first = start()
  await first.isOpen()
  const second = start()
  await t.waitFor(() => assert.equal(second.ends.length, 1), { timeout: 20_000 })
  assert.match(second.ends[0]!, /^Studio is running already, probably in a terminal\. Stop it there, then try again\.$/)
})

test('a Node that can\'t start is a plain message, and stopping it doesn\'t wait', async (t) => {
  const { root, env, log } = desktop(t)
  const ends: (string | null)[] = []
  const engine = startEngine({ node: '/no/such/node', program: PROGRAM, folder: root, env, log, onAddress() {}, onEnd: (problem) => ends.push(problem) })
  await engine.stop()
  assert.match(ends[0]!, /^Studio's own Node can't start: /)
  assert.equal(ends.length, 1)
})
