import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { serveConfined } from '../src/index.ts'
import { allowOwnServers } from '../src/own-servers.ts'
import { pretendHome } from './fixture.ts'
import { listen } from './helpers.ts'
import { SITE } from './site.ts'

const serverOutside = (t: TestContext, port?: number) => listen(t, createServer((socket) => socket.end()), port)

/** Where people run their own servers, below the ports that macOS gives out at random. */
async function lowServerOutside(t: TestContext): Promise<number> {
  for (let port = 23_000 + Math.floor(Math.random() * 20_000); ; port++) {
    const started = await serverOutside(t, port).catch(() => null)
    if (started) return started
  }
}

// Prints one line per try: its name and what happened.
const TRIES = `
import { createServer, connect } from 'node:net'
import { createSocket } from 'node:dgram'
const [low, high, opened] = process.argv.slice(2).map(Number)
const say = (name, result) => console.log(name + ': ' + result)
const reach = (port) => new Promise((done) => {
  const socket = connect(port, '127.0.0.1', () => { socket.destroy(); done('reached') })
  socket.on('error', ({ code }) => done(code))
})
const udp = (port) => new Promise((done) => {
  const socket = createSocket('udp4').on('error', ({ code }) => done(code))
  socket.connect(port, '127.0.0.1', (error) => done(error ? error.code : 'reached'))
})
const listenOn = (port, host) => new Promise((done) => {
  const server = createServer().on('error', ({ code }) => done(code)).listen(port, host, () => server.close(() => done('yes')))
})
const server = createServer((socket) => socket.end())
server.on('error', ({ code }) => { say('listen', code); process.exit() })
server.listen(0, '127.0.0.1', async () => {
  say('listen', 'yes')
  say('own', await reach(server.address().port))
  say('low', await reach(low))
  say('high', await reach(high))
  say('opened', await reach(opened))
  say('below', await reach(49151))
  for (const [port, host] of [[20000, '127.0.0.1'], [20999, '::1'], [20500, '0.0.0.0']]) say('preview ' + port, await listenOn(port, host))
  say('udp', await udp(server.address().port))
  process.exit()
})
`

async function tries(t: TestContext, ownServers: boolean) {
  const { copy, policy, run } = pretendHome(t)
  const [low, high, opened] = [await lowServerOutside(t), await serverOutside(t), await serverOutside(t)]
  writeFileSync(join(copy, 'tries.mjs'), TRIES)
  Object.assign(policy, { ownServers, localPorts: [opened] })
  const { stdout, stderr } = await run([process.execPath, 'tries.mjs', String(low), String(high), String(opened)])
  assert.equal(stderr, '')
  return Object.fromEntries(stdout.trim().split('\n').map((line) => line.split(': ')))
}

const onlyMac = { skip: process.platform !== 'darwin' && 'on Linux every job has a network of its own' }

test('a job that may run servers reaches its own, and no other that was already there', onlyMac, async (t) => {
  assert.deepEqual(await tries(t, true), {
    listen: 'yes', own: 'reached', low: 'EPERM', high: 'EPERM', opened: 'reached', below: 'EPERM', udp: 'EPERM',
    'preview 20000': 'EPERM', 'preview 20999': 'EPERM', 'preview 20500': 'EPERM',
  })
})

test('a job with servers of its own can still have one for the browser', onlyMac, async (t) => {
  const { url, stop } = await serveConfined({ ...pretendHome(t).policy, ownServers: true }, (port) => [process.execPath, '-e', SITE, String(port)])
  t.after(stop)
  assert.equal(await (await fetch(url)).text(), 'hello')
})

test('other jobs cannot run servers at all', onlyMac, async (t) => {
  assert.deepEqual(await tries(t, false), { listen: 'EPERM' })
})

test('ports that are taken are closed again, after the rule that opens them', () => {
  const rules = allowOwnServers('before\n; Network\nafter', [5037, 50_000]).split('\n')
  assert.equal(rules[0], 'before')
  assert.equal(rules.at(-1), 'after')
  assert.equal(rules.at(-2), '(deny network-outbound (remote tcp "localhost:50000"))')
  assert.doesNotMatch(rules.join(), /5037/) // never open to begin with
})
