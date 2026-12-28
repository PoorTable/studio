import { SandboxManager } from '@anthropic-ai/sandbox-runtime'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { checkBoundary, openBoundary } from '../src/index.ts'
import { pretendHome } from './fixture.ts'

test('this computer can enforce the boundary', async () => {
  const { ok, problems } = await checkBoundary()
  assert.deepEqual(problems, [])
  assert.equal(ok, true)
})

test('writes inside the working copy', async (t) => {
  const { copy, run } = pretendHome(t)
  const { code, stderr } = await run(['sh', '-c', 'echo hi > ok.txt'])
  assert.equal(code, 0, stderr)
  assert.ok(existsSync(join(copy, 'ok.txt')))
})

test('cannot write outside it', async (t) => {
  const { outside, run } = pretendHome(t)
  const { code } = await run(['touch', join(outside, 'x')])
  assert.notEqual(code, 0)
  assert.ok(!existsSync(join(outside, 'x')))
})

test('cannot write through a link that leads outside', async (t) => {
  const { copy, outside, run } = pretendHome(t)
  symlinkSync(outside, join(copy, 'link'))
  await run(['touch', 'link/x'])
  assert.ok(!existsSync(join(outside, 'x')))
})

test('records which files were refused', { skip: process.platform !== 'darwin' && 'only macOS reports these' }, async (t) => {
  const { outside, open, run } = pretendHome(t)
  await run(['touch', join(outside, 'x')])
  const { refusals } = await open()
  const isRecorded = () => refusals().some((r) => r.kind === 'file' && r.target === join(outside, 'x'))
  for (let i = 0; i < 40 && !isRecorded(); i++) await wait(50) // the system log arrives a moment later
  assert.ok(isRecorded(), JSON.stringify(refusals()))
})

test('can read git history but not change it', async (t) => {
  const { run } = pretendHome(t)
  assert.equal((await run(['cat', '.git/HEAD'])).code, 0)
  assert.notEqual((await run(['sh', '-c', 'echo x > .git/HEAD'])).code, 0)
})

test('cannot read the rest of the home folder', async (t) => {
  const { home, run } = pretendHome(t)
  const { code, stdout } = await run(['cat', join(home, 'secret.txt')])
  assert.notEqual(code, 0)
  assert.doesNotMatch(stdout, /top secret/)
})

test('sees only named variables', async (t) => {
  const { agentHome, tempDir, run } = pretendHome(t)
  const mine = { STUDIO_TEST_SECRET: 'leak', JAVA_TOOL_OPTIONS: '-Dkey=leak' }
  Object.assign(process.env, mine)
  t.after(() => { for (const name of Object.keys(mine)) delete process.env[name] })
  const { stdout } = await run(['env'], { NAMED: 'yes' })
  assert.doesNotMatch(stdout, /leak/)
  assert.match(stdout, /^NAMED=yes$/m)
  assert.match(stdout, new RegExp(`^HOME=${RegExp.escape(agentHome)}$`, 'm'))
  assert.match(stdout, new RegExp(`^TMPDIR=${RegExp.escape(tempDir)}$`, 'm'))
})

test('programs still start when PATH has private folders on it', async (t) => {
  const { home, policy, run } = pretendHome(t)
  const [closed, opened] = [join(home, 'closed', 'bin'), join(home, 'opened', 'bin')]
  for (const folder of [closed, opened]) mkdirSync(folder, { recursive: true })
  symlinkSync(join(home, 'closed'), join(home, 'linked')) // looking behind a private link fails with EPERM, which ends the search
  symlinkSync(join(home, 'opened'), join(home, 'shortcut')) // Node version managers do this
  policy.readable = [join(home, 'opened')]
  const before = process.env.PATH
  t.after(() => { process.env.PATH = before })
  process.env.PATH = [join(home, 'linked', 'bin'), closed, join(home, 'shortcut', 'bin'), join(home, 'missing'), '', before].join(':')
  const script = "const { error, stdout } = require('node:child_process').spawnSync('sh', ['-c', 'echo $PATH']); console.log(error ?? String(stdout))"
  const { stdout } = await run([process.execPath, '-e', script])
  assert.doesNotMatch(stdout, /Error/)
  assert.ok(stdout.startsWith(`${opened}:`), stdout)
})

test('reaches the allowed local port and no other', async (t) => {
  const { policy, run } = pretendHome(t)
  const listen = async () => {
    const server = createServer((_, response) => response.end('hello')).listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    t.after(() => server.close())
    return (server.address() as AddressInfo).port
  }
  const [allowed, other] = [await listen(), await listen()]
  policy.localPorts = [allowed]
  assert.equal((await run(['curl', '-s', '-m', '5', `http://127.0.0.1:${allowed}`])).stdout, 'hello')
  assert.notEqual((await run(['curl', '-s', '-m', '5', `http://127.0.0.1:${other}`])).stdout, 'hello')
})

test('refuses and records an unlisted site', async (t) => {
  const { run } = pretendHome(t)
  const { code, refusals } = await run(['curl', '-s', '-m', '5', 'https://example.com'])
  assert.notEqual(code, 0)
  assert.ok(refusals.some((r) => r.kind === 'network' && r.target === 'example.com:443'), JSON.stringify(refusals))
})

test('a second boundary is refused while one is open', async (t) => {
  const { policy, open } = pretendHome(t)
  await open()
  await assert.rejects(openBoundary(policy), /Another job is already running/)
})

test('nothing starts once it is closed', async (t) => {
  const { open } = pretendHome(t)
  const boundary = await open()
  await boundary.close()
  await assert.rejects(boundary.start(['true'], {}), /closed/)
})

test('the limits hold after the sandbox package resets itself, as it does on Ctrl+C', async (t) => {
  const { home, copy, outside, open, run } = pretendHome(t)
  await open()
  await SandboxManager.reset()
  const { stdout } = await run(['sh', '-c', `touch in.txt '${outside}/x'; cat '${home}/secret.txt'; curl -s -m 5 https://example.com`])
  assert.equal(stdout, '')
  assert.ok(existsSync(join(copy, 'in.txt')))
  assert.ok(!existsSync(join(outside, 'x')))
})
