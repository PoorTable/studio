import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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

test('stop ends a program that also left the folder', async (t) => {
  // Writes through a file that is already open, so only its sandbox still says where it belongs.
  const leave = `
    const beat = require('node:fs').openSync('beat', 'a')
    process.chdir('/')
    setInterval(() => require('node:fs').writeSync(beat, 'x'), 50)`
  // It ends once the other one runs. On Linux that ends the whole job.
  const start = `
    require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(leave)}], { detached: true, stdio: 'ignore' })
    setInterval(() => { if (require('node:fs').existsSync('beat')) process.exit(0) }, 20)`
  const { child, beat } = await startBeating(t, [process.execPath, '-e', start])
  assert.equal((await child.exited).code, 0)
  await child.stop()
  await assertStopped(beat)
})

test('stop ends a program that keeps replacing itself', async (t) => {
  // One process at a time, and never more than 20,000 in all.
  const chain = 'open B, ">>", "beat"; for (1..20000) { exit if fork; syswrite B, "x"; select undef, undef, undef, 0.001 }'
  const { child, beat } = await startBeating(t, ['perl', '-e', chain])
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
  const own = () => {
    const program = spawn('sleep', ['60'], { cwd: copy, stdio: 'ignore', detached: true })
    t.after(() => program.kill('SIGKILL'))
    return program
  }
  const before = own()
  const boundary = await open()
  const child = await boundary.start(['sh', '-c', LOOP], {})
  await t.waitFor(() => assert.ok(existsSync(join(copy, 'beat'))), { timeout: 10_000 })
  const later = own() // As an editor starts its language server.
  await child.stop()
  await assertStopped(join(copy, 'beat'))
  assert.deepEqual([before, later].map(({ exitCode, signalCode }) => exitCode ?? signalCode), [null, null])
})

test('stop ends one program of a boundary and leaves the others', async (t) => {
  const { copy, open } = pretendHome(t)
  const boundary = await open()
  const first = await boundary.start(['sh', '-c', LOOP], {})
  const second = await boundary.start(['cat'], {})
  await t.waitFor(() => assert.ok(existsSync(join(copy, 'beat'))), { timeout: 10_000 })
  await first.stop()
  await assertStopped(join(copy, 'beat'))
  second.stdin.end()
  assert.equal((await second.exited).code, 0)
})

test('what a job started ends when the program that opened its boundary is killed', async (t) => {
  const { copy, policy } = pretendHome(t)
  const beat = join(copy, 'beat')
  const script = `
    import { openBoundary } from ${JSON.stringify(join(import.meta.dirname, '../src/index.ts'))}
    const boundary = await openBoundary(JSON.parse(process.argv[1]))
    await boundary.start(['sh', '-c', process.argv[2]], {})`
  // In the background and with a time limit of its own, so that nothing stays if this fails.
  const loop = '(for i in $(seq 200); do echo x >> beat; sleep 0.1; done) </dev/null >/dev/null 2>&1 & cat'
  const before = process.platform === 'linux' ? bridges() : []
  const studio = spawn(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(policy), loop], { stdio: ['ignore', 'ignore', 'inherit'] })
  t.after(() => studio.kill('SIGKILL'))
  await t.waitFor(() => assert.ok(existsSync(beat)), { timeout: 15_000 })
  studio.kill('SIGKILL')
  await t.waitFor(() => assertStopped(beat), { timeout: 8000 })
  if (process.platform === 'linux') await t.waitFor(() => assert.deepEqual(bridges().filter((each) => !before.includes(each)), []), { timeout: 8000 })
})

/** What the sandbox package runs next to jobs on Linux. */
const bridges = () => readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
  try {
    const command = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ')
    return command.includes('UNIX-LISTEN:') && command.includes(tmpdir()) ? [`${pid} ${command}`] : []
  } catch {
    return []
  }
})
