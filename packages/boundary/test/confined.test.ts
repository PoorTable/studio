import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { runConfined, serveConfined, type Policy } from '../src/index.ts'
import { pretendHome } from './fixture.ts'
import { assertStopped, listen } from './helpers.ts'
import { SITE, sayTo } from './site.ts'

const LOOP = 'while :; do echo x >> beat; sleep 0.1; done'
const site = (port: number) => [process.execPath, '-e', SITE, String(port)]
const running = (t: TestContext, beat: string) => t.waitFor(() => assert.ok(existsSync(beat), 'it never started'), { timeout: 15_000 })

/** Starts a site that ends with the test. */
async function serve(t: TestContext, policy: Policy, ...more: string[]) {
  const server = await serveConfined(policy, (port) => [...site(port), ...more])
  t.after(() => server.stop())
  return server
}

/** Fails when this server starts, and stops it then. */
async function assertRefused(starting: ReturnType<typeof serveConfined>, why: RegExp) {
  starting.then((server) => server.stop(), () => {})
  await assert.rejects(starting, why)
}

test('says how a command ended and what it printed', async (t) => {
  const { policy, tempDir } = pretendHome(t)
  let heard = ''
  const { code, timedOut, output, refusals } = await runConfined(policy, ['sh', '-c', 'echo "$WORD $TMPDIR"; echo né >&2; read nothing; exit 4'], {
    env: { WORD: 'hello' },
    onOutput: (text) => { heard += text },
  })
  assert.deepEqual({ code, timedOut, refusals }, { code: 4, timedOut: false, refusals: [] })
  for (const line of [`hello ${tempDir}\n`, 'né\n']) assert.ok(output.includes(line), output)
  assert.equal(heard, output)
})

test('two jobs at once, and neither can use what the other has', async (t) => {
  const jobs = [pretendHome(t), pretendHome(t)] as const
  // Each server answers when both jobs have asked, so this only ends if they run at the same time.
  const both = Promise.withResolvers<void>()
  let asked = 0
  for (const [i, { policy, copy }] of jobs.entries()) {
    writeFileSync(join(copy, 'mine.txt'), `kept by ${i}`)
    policy.privateRoots = jobs.map(({ home }) => home)
    policy.localPorts = [await listen(t, createServer(async (_, response) => {
      if (++asked === 2) both.resolve()
      await both.promise
      response.end(`served to ${i}`)
    }))]
  }
  const results = await Promise.all(jobs.map(({ policy }, i) => {
    const other = jobs[1 - i]!
    return runConfined(policy, ['sh', '-c', `
      curl -s -m 20 "http://127.0.0.1:$1"; cat mine.txt
      curl -s -m 5 "http://127.0.0.1:$2"; curl -s -m 5 --noproxy '' "http://127.0.0.1:$2"
      cat "$3/mine.txt"; touch "$3/x"`, 'sh', String(policy.localPorts[0]), String(other.policy.localPorts[0]), other.copy])
  }))
  for (const [i, { output }] of results.entries()) {
    assert.deepEqual(output.match(/(kept by|served to) \d/g)?.toSorted(), [`kept by ${i}`, `served to ${i}`], output)
  }
  assert.equal(asked, 2)
  for (const { copy } of jobs) assert.ok(!existsSync(join(copy, 'x')))
})

test('keeps the end of a long output and passes on all of it', async (t) => {
  const { policy } = pretendHome(t)
  let size = 0
  const script = 'process.stdout.write("a".repeat(300_000), () => process.stderr.write("b".repeat(100_000)))'
  const { code, output } = await runConfined(policy, [process.execPath, '-e', script], { onOutput: (text) => { size += text.length } })
  assert.equal(code, 0)
  assert.ok(size >= 400_000)
  assert.equal(output.length, 200_000)
  assert.ok(output.match(/b/g)!.length >= 100_000)
})

test('stops everything at the time limit, and keeps what it said', async (t) => {
  const { policy, copy } = pretendHome(t)
  const result = await runConfined(policy, ['sh', '-c', `echo hello; (${LOOP}) & wait`], { timeLimitMs: 2000 })
  assert.deepEqual([result.code, result.timedOut], [null, true])
  assert.match(result.output, /hello/)
  assert.ok(existsSync(join(copy, 'beat')))
  await assertStopped(join(copy, 'beat'))
})

test('a job that left something running still ends', async (t) => {
  const { policy, copy } = pretendHome(t)
  const { code } = await runConfined(policy, ['sh', '-c', `(${LOOP}) & sleep 0.5; exit 3`], { timeLimitMs: 20_000 })
  assert.equal(code, 3)
  await assertStopped(join(copy, 'beat'))
})

test('a cancelled command stops before the caller hears of it', async (t) => {
  const { policy, copy } = pretendHome(t)
  const cancel = new AbortController()
  const result = runConfined(policy, ['sh', '-c', LOOP], { signal: cancel.signal })
  await running(t, join(copy, 'beat'))
  cancel.abort(new Error('enough'))
  await assert.rejects(result, /enough/)
  await assertStopped(join(copy, 'beat'))
  await assert.rejects(runConfined(policy, ['true'], { signal: cancel.signal }), /enough/)
})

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
  assert.throws(() => process.kill(-pid, 0), /ESRCH/, 'something that the helper started is still running')
})

test('a job that is only starting ends when its helper is killed', { skip: process.platform !== 'darwin' && 'only macOS takes long to start one' }, async (t) => {
  const { policy, copy } = pretendHome(t)
  const result = runConfined({ ...policy, ownServers: true }, ['sh', '-c', `(${LOOP}) & wait`]) // Its rules take seconds to read.
  result.catch(() => {})
  const pid = await helper()
  await t.waitFor(async () => assert.match((await promisify(execFile)('ps', ['-axo', 'ppid=,comm='])).stdout, new RegExp(`^ *${pid} .*sandbox-exec$`, 'm')), { timeout: 15_000 })
  process.kill(pid, 'SIGKILL')
  await assert.rejects(result, /helper stopped unexpectedly/)
  await wait(8000)
  assert.ok(!existsSync(join(copy, 'beat')))
})

test('the time limit counts when the helper hangs', async (t) => {
  const { policy, copy } = pretendHome(t)
  const result = runConfined(policy, ['sh', '-c', LOOP], { timeLimitMs: 2000 })
  await running(t, join(copy, 'beat'))
  const pid = await helper()
  t.after(() => { try { process.kill(pid, 'SIGCONT') } catch {} }) // Or it would stay when this test fails.
  process.kill(pid, 'SIGSTOP')
  const ended = await Promise.race([result, wait(16_000, null, { ref: false })])
  assert.deepEqual([ended?.code, ended?.timedOut], [null, true])
  await assertStopped(join(copy, 'beat'))
})

test('says why a command could not start', async (t) => {
  const { policy } = pretendHome(t)
  await assert.rejects(runConfined({ ...policy, workingCopy: join(policy.workingCopy, 'missing') }, ['true']), /ENOENT.*missing/)
})

test('refusals come back', async (t) => {
  const { policy } = pretendHome(t)
  const { refusals } = await runConfined(policy, ['curl', '-s', '-m', '5', 'https://example.com'])
  assert.deepEqual(refusals.filter(({ kind }) => kind === 'network').map(({ target }) => target), ['example.com:443'])
})

test('the browser of this computer reaches a confined server, also over a WebSocket', async (t) => {
  const { policy } = pretendHome(t)
  const { url, stop, ended } = await serve(t, policy)
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.equal(await (await fetch(url)).text(), 'hello')
  assert.equal((await (await fetch(`${url}/long?size=3000000`)).text()).length, 3_000_000)
  assert.equal(await sayTo(url, 'hello there'), 'hello there')
  assert.ok(Number(new URL(url).port) < 49_152, 'a job with servers of its own could reach it')
  await stop()
  await ended
  await assert.rejects(fetch(url))
  await stop() // Once more does nothing.
})

test('a server is limited like any other job, and other jobs do not reach it', async (t) => {
  const { url } = await serve(t, pretendHome(t).policy)
  // Straight to the port and through the sandbox's proxy.
  const nosy = 'curl -s -m 5 "$0"; curl -s -m 5 --noproxy "" "$0"; cat "$HOME/../../../secret.txt"'
  const other = await serveConfined(pretendHome(t).policy, (port) => ['sh', '-c', `${nosy}; echo tried; exec "$@"`, url, ...site(port)])
  assert.equal(await (await fetch(other.url)).text(), 'hello')
  await other.stop()
  const { output } = await runConfined(pretendHome(t).policy, ['sh', '-c', `${nosy}; echo tried`, url])
  for (const said of [await other.ended, output]) {
    assert.match(said, /tried/)
    assert.doesNotMatch(said, /hello|top secret/)
  }
  assert.equal(await (await fetch(url)).text(), 'hello')
})

test('a server that ends says so, with what it printed', async (t) => {
  const { policy } = pretendHome(t)
  const { url, ended, stop } = await serve(t, policy)
  await assert.rejects(fetch(`${url}/end`))
  assert.match(await ended, /good bye/)
  await assert.rejects(fetch(url))
  const timers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length
  const before = timers()
  await stop()
  assert.equal(timers(), before, 'it keeps Studio waiting for something that has ended')
})

test('a server that ends too soon or never answers is an error, with what it printed', async (t) => {
  const { policy, copy } = pretendHome(t)
  await assert.rejects(serveConfined(policy, () => ['sh', '-c', 'echo no luck; exit 1']), /ended before it answered[^]*no luck/)
  await assert.rejects(serveConfined(policy, () => ['sh', '-c', `echo busy; ${LOOP}`], { readyWithinMs: 2000 }), /didn't answer within 2 seconds[^]*busy/)
  await assertStopped(join(copy, 'beat'))
})

test('a server can be cancelled while it starts and later', async (t) => {
  const { policy, copy } = pretendHome(t)
  const early = new AbortController()
  const starting = serveConfined(policy, () => ['sh', '-c', LOOP], { signal: early.signal })
  await running(t, join(copy, 'beat'))
  early.abort(new Error('enough'))
  await assert.rejects(starting, /enough/)
  await assertStopped(join(copy, 'beat'))

  const late = new AbortController()
  const { url, ended } = await serveConfined(policy, site, { signal: late.signal })
  late.abort()
  await ended
  await assert.rejects(fetch(url))
})

const onlyMac = { skip: process.platform !== 'darwin' && 'on Linux nothing outside the job can reach it' }
test('a server that other computers could reach is refused', onlyMac, async (t) => {
  await assertRefused(serveConfined(pretendHome(t).policy, (port) => [...site(port), '0.0.0.0']), /has to listen on 127\.0\.0\.1/)
  const both = `${SITE}; require('node:net').createServer().listen({ port: process.argv[1], host: '::', ipv6Only: true })`
  await assertRefused(serveConfined(pretendHome(t).policy, (port) => [process.execPath, '-e', both, String(port)]), /has to listen on 127\.0\.0\.1/)
})

test("another program's answer never counts as the server's", async (t) => {
  const { policy, copy } = pretendHome(t)
  await assertRefused(serveConfined(policy, (port) => {
    void listen(t, createServer((_, response) => response.end('fake')), port)
    return ['sh', '-c', LOOP]
  }), /another program|EADDRINUSE/i)
  await assertStopped(join(copy, 'beat'))
})

test('a job that is cancelled right away never starts', async (t) => {
  const { policy, copy } = pretendHome(t)
  for (const start of [
    (signal: AbortSignal) => runConfined(policy, ['touch', 'beat'], { signal }),
    (signal: AbortSignal) => serveConfined(policy, (port) => ['sh', '-c', `touch beat; exec "$@"`, 'sh', ...site(port)], { signal }).then(async (server) => {
      await server.stop()
      return 'it started'
    }),
  ]) {
    const cancel = new AbortController()
    const result = start(cancel.signal)
    cancel.abort(new Error('enough'))
    await assert.rejects(result, /enough/)
    assert.ok(!existsSync(join(copy, 'beat')))
  }
})

test('everything ends when Studio is killed', async (t) => {
  const [job, server] = [pretendHome(t), pretendHome(t)]
  const script = `
    import { runConfined, serveConfined } from ${JSON.stringify(resolve(import.meta.dirname, '../src/index.ts'))}
    const [job, server, loop, site] = JSON.parse(process.argv[1])
    runConfined(job, ['sh', '-c', '(' + loop + ') & wait'])
    const { url } = await serveConfined(server, (port) => [process.execPath, '-e', site, String(port)])
    console.log(url)`
  const studio = spawn(process.execPath, ['--input-type=module', '-e', script, JSON.stringify([job.policy, server.policy, LOOP, SITE])], { stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => studio.kill('SIGKILL'))
  const url = String(await new Promise((done) => studio.stdout.once('data', done))).trim()
  const beat = join(job.copy, 'beat')
  await running(t, beat)
  assert.equal(await (await fetch(url)).text(), 'hello')
  studio.kill('SIGKILL')
  await t.waitFor(() => assert.rejects(fetch(url)), { timeout: 10_000 })
  await t.waitFor(() => assertStopped(beat), { timeout: 10_000 })
})
