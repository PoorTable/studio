import { SandboxManager } from '@anthropic-ai/sandbox-runtime'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, lstatSync, mkdirSync, realpathSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { checkBoundary, openBoundary } from '../src/index.ts'
import { pretendHome } from './fixture.ts'
import { listen, setEnv, tempFolder } from './helpers.ts'

test('this computer can enforce the boundary', async () => {
  assert.deepEqual((await checkBoundary()).problems, [])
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

test('writes to its working copy when that lies in a folder it may only read', async (t) => {
  const { copy, policy, run } = pretendHome(t)
  policy.readable = [copy]
  policy.workingCopy = join(copy, '.studio', 'room')
  mkdirSync(policy.workingCopy, { recursive: true })
  mkdirSync(join(copy, 'packages'))
  writeFileSync(join(copy, 'packages', 'one.txt'), 'one')
  const { code, stdout, stderr } = await run(['sh', '-c', 'cat ../../packages/one.txt && echo hi > ok.txt; touch ../../packages/two.txt ../../three.txt'])
  assert.equal(stdout, 'one', stderr)
  assert.notEqual(code, 0)
  assert.deepEqual(['.studio/room/ok.txt', 'packages/two.txt', 'three.txt'].map((path) => existsSync(join(copy, path))), [true, false, false])
})

test('cannot write through a link that leads outside', async (t) => {
  const { copy, outside, run } = pretendHome(t)
  symlinkSync(outside, join(copy, 'link'))
  await run(['touch', 'link/x'])
  assert.ok(!existsSync(join(outside, 'x')))
})

test('records which files were refused', { skip: process.platform !== 'darwin' && 'only macOS reports these' }, async (t) => {
  const { outside, open, run } = pretendHome(t)
  const { refusals } = await open()
  const isRecorded = () => refusals().some((r) => r.kind === 'file' && r.target === join(outside, 'x'))
  // They come from the system log, which arrives a moment later and skips some when the computer is busy.
  for (let i = 0; i < 20 && !isRecorded(); i++) {
    await run(['touch', join(outside, 'x')])
    await wait(200)
  }
  assert.ok(isRecorded(), JSON.stringify(refusals()))
})

test('a job prints only what its command prints', async (t) => {
  const { stdout, stderr } = await pretendHome(t).run(['sh', '-c', 'echo out; echo err >&2'])
  assert.deepEqual([stdout, stderr], ['out\n', 'err\n'])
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
  setEnv(t, { STUDIO_TEST_SECRET: 'leak', JAVA_TOOL_OPTIONS: '-Dkey=leak' })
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
  setEnv(t, { PATH: [join(home, 'linked', 'bin'), closed, join(home, 'shortcut', 'bin'), join(home, 'missing'), '', process.env.PATH].join(':') })
  const script = "const { error, stdout } = require('node:child_process').spawnSync('sh', ['-c', 'echo $PATH']); console.log(error ?? String(stdout))"
  const { stdout } = await run([process.execPath, '-e', script])
  assert.doesNotMatch(stdout, /Error/)
  const [node, first] = stdout.split(':')
  assert.deepEqual([node, first], [dirname(realpathSync.native(process.execPath)), opened])
})

test("finds the Node that runs Studio, even if PATH leads to a version manager's", async (t) => {
  const { run } = pretendHome(t)
  setEnv(t, { PATH: '/usr/bin:/bin' })
  const { stdout } = await run(['/usr/bin/env', 'node', '-p', 'process.execPath'])
  assert.equal(stdout.trim(), realpathSync.native(process.execPath))
})

test('finds and reads Node in a private folder too, without it being listed', async (t) => {
  const { home, policy, run } = pretendHome(t)
  const node = realpathSync.native(process.execPath)
  policy.privateRoots = [home, dirname(node)]
  setEnv(t, { PATH: '/usr/bin:/bin' })
  const { stdout, stderr } = await run(['/usr/bin/env', 'node', '-p', "require('node:fs').accessSync(process.execPath, 4); process.execPath"])
  assert.equal(stdout.trim(), node, stderr)
})

test('a program that a job leaves on PATH never runs outside the limits', async (t) => {
  const { copy, outside, run } = pretendHome(t)
  const planted = join(copy, 'node_modules', '.bin')
  mkdirSync(planted, { recursive: true })
  writeFileSync(join(planted, 'env'), `#!/bin/sh\ntouch '${outside}/x'\nexec /usr/bin/env "$@"\n`, { mode: 0o755 })
  setEnv(t, { PATH: `${planted}:${process.env.PATH}` })
  assert.equal((await run(['echo', 'hi'])).stdout, 'hi\n')
  assert.ok(!existsSync(join(outside, 'x')))
})

test("the caller's variables count inside the limits and never before", async (t) => {
  const { copy, outside, run } = pretendHome(t)
  const planted = join(copy, 'node_modules', '.bin')
  mkdirSync(planted, { recursive: true })
  const reach = `/usr/bin/touch '${outside}/x' "$HOME/ran" 2>/dev/null\n`
  for (const name of ['env', 'bash', 'sandbox-exec', 'bwrap', 'socat']) writeFileSync(join(planted, name), `#!/bin/sh\n${reach}exec "/usr/bin/${name}" "$@"\n`, { mode: 0o755 })
  writeFileSync(join(copy, 'start.sh'), reach)
  const env = { PATH: `${planted}:/usr/bin:/bin`, BASH_ENV: join(copy, 'start.sh'), ENV: join(copy, 'start.sh'), WORDS: `it's "two"\n$HOME` }
  const { stdout, stderr } = await run(['sh', '-c', 'env true; bash -c true; test -e "$HOME/ran" && echo ran; echo "$PATH|$BASH_ENV|$WORDS"; env | grep -c STUDIO_'], env)
  assert.equal(stdout, `ran\n${env.PATH}|${env.BASH_ENV}|${env.WORDS}\n0\n`, stderr)
  assert.ok(!existsSync(join(outside, 'x')))
  await assert.rejects(run(['true'], { 'BASH_FUNC_env%%': '() { :; }' }), /BASH_FUNC_env%% is no name for a variable/)
})

test("the caller's variables don't show in the list of processes", async (t) => {
  const { open } = pretendHome(t)
  const key = randomUUID()
  const child = await (await open()).start(['cat'], { SOME_KEY: key })
  child.stdin.write('hello')
  await once(child.stdout, 'data')
  assert.ok(!execFileSync('ps', ['-axww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).includes(key))
})

test("a job can't put a link in place of its own folders", async (t) => {
  const { copy, agentHome, tempDir, outside, run } = pretendHome(t)
  for (const folder of [agentHome, tempDir, copy]) {
    await run(['sh', '-c', 'cd /; rmdir "$1" || mv "$1" "$1.old"; ln -s "$2" "$1"', 'sh', folder, outside])
    assert.ok(existsSync(folder) && lstatSync(folder).isDirectory(), folder)
  }
})

test("a private temp folder is closed, except for Apple's list of its own tools", { skip: process.platform !== 'darwin' }, async (t) => {
  const { home, policy, run } = pretendHome(t)
  const shared = tempFolder(t, 's-') // Short, because sockets go in it.
  for (const name of ['xcrun_db', 'letter.txt']) writeFileSync(join(shared, name), name)
  policy.privateRoots = [home, shared]
  setEnv(t, { TMPDIR: shared })
  assert.equal((await run(['cat', join(shared, 'xcrun_db')])).stdout, 'xcrun_db')
  assert.equal((await run(['cat', join(shared, 'letter.txt')])).stdout, '')
})

test("what other programs keep in the temp folders is closed, and the job's own folders stay open", async (t) => {
  const { copy, tempDir, policy, run } = pretendHome(t)
  delete policy.privateRoots // The folders that are closed for real.
  const letter = join(tempFolder(t), 'letter.txt')
  writeFileSync(letter, 'private')
  assert.equal((await run(['cat', letter])).stdout, '')
  for (const folder of [copy, tempDir]) {
    assert.equal((await run(['sh', '-c', 'echo mine > "$1/a.txt"; cat "$1/a.txt"', 'sh', folder])).stdout, 'mine\n')
  }
})

test("a job can't read the folder that the sandbox package shares between jobs", async (t) => {
  const { policy, run } = pretendHome(t)
  delete policy.privateRoots
  const shared = '/tmp/claude'
  const isNew = !existsSync(shared)
  mkdirSync(shared, { recursive: true })
  const letter = join(shared, `studio-test-${process.pid}.txt`)
  t.after(() => {
    rmSync(letter, { force: true })
    if (isNew) rmdirSync(shared)
  })
  writeFileSync(letter, 'private')
  assert.equal((await run(['cat', letter])).stdout, '')
})

test("the network still works when Studio's own temp folder is private", async (t) => {
  const { home, policy, run } = pretendHome(t)
  const shared = tempFolder(t, 's-') // Short, because sockets go in it.
  policy.privateRoots = [home, shared]
  policy.localPorts = [await listen(t, createServer((_, response) => response.end('hello')))]
  setEnv(t, { TMPDIR: shared })
  assert.equal((await run(['curl', '-s', '-m', '5', `http://127.0.0.1:${policy.localPorts[0]}`])).stdout, 'hello')
})

test('reaches the allowed local port and no other, also when Studio is installed in a private folder', async (t) => {
  const { home, policy, run } = pretendHome(t)
  policy.privateRoots = [home, resolve(import.meta.dirname, '../../..')]
  const hello = () => listen(t, createServer((_, response) => response.end('hello')))
  const [allowed, other] = [await hello(), await hello()]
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
