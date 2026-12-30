import { SandboxManager } from '@anthropic-ai/sandbox-runtime'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { get, type IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { openDoor } from '../src/door.ts'
import { RELAY } from '../src/policy.ts'
import { freePort } from './helpers.ts'
import { SITE, sayTo } from './site.ts'

/**
 * Runs a site behind the relay and the sandbox package's real proxy, the way a Linux job does. Only
 * the job's own network is missing, so this works on macOS too, and the site needs another port.
 */
async function openSite(t: TestContext) {
  t.after(() => job && process.kill(-job.pid!)) // First, so that it doesn't see the door close.
  let job: ChildProcess | undefined
  const [port, inside] = [await freePort(), await freePort()]
  const door = await openDoor(port)
  t.after(door.close)
  await SandboxManager.initialize({
    network: { allowedDomains: [`127.0.0.1:${door.port}`], deniedDomains: [] },
    filesystem: { denyRead: [], allowWrite: [], denyWrite: [] },
  })
  t.after(() => SandboxManager.reset())
  const url = `http://127.0.0.1:${port}`
  await assert.rejects(fetch(url), 'nobody is in yet')

  job = spawn(process.execPath, [RELAY, '', process.execPath, '-e', SITE, String(inside)], {
    stdio: ['ignore', 'inherit', 'inherit'],
    detached: true, // A group of its own, so that the site ends with the relay.
    env: {
      HTTP_PROXY: `http://job:${SandboxManager.getProxyAuthToken()}@localhost:${SandboxManager.getProxyPort()}`,
      STUDIO_DOOR: `${inside}:${door.port}:${door.password}`,
    },
  })
  await t.waitFor(() => fetch(url), { timeout: 10_000 })
  return { url, door, job }
}

async function answer(url: string): Promise<IncomingMessage> {
  const [response] = await once(get(url, { agent: false }), 'response') as [IncomingMessage]
  return response
}

test('many visitors at once each get their own answer', async (t) => {
  const { url } = await openSite(t)
  const words = Array.from({ length: 150 }, (_, i) => `visitor ${i} `.repeat(500))
  const answers = await Promise.all(words.map(async (body) => (await fetch(`${url}/echo`, { method: 'POST', body })).text()))
  assert.deepEqual(answers, words)
})

test('long answers arrive whole, and one that nobody reads holds up no other', async (t) => {
  const { url } = await openSite(t)
  const long = `${url}/long?size=3000000`
  const unread = await Promise.all(Array.from({ length: 10 }, () => answer(long)))
  for (const pause of [0, 1]) {
    let size = 0
    for await (const piece of await answer(long)) {
      size += piece.length
      if (pause) await wait(pause)
    }
    assert.equal(size, 3_000_000)
  }
  for (const response of unread) response.destroy()
})

test('a WebSocket works both ways', async (t) => {
  const { url } = await openSite(t)
  assert.equal(await sayTo(url, 'hello there'), 'hello there')
})

test('nobody else can answer for the job', async (t) => {
  const port = await freePort()
  const door = await openDoor(port)
  t.after(door.close)
  const stranger = connect(door.port, '127.0.0.1').on('error', () => {})
  stranger.write('x'.repeat(door.password.length))
  await Promise.race([once(stranger, 'close'), wait(2000)])
  assert.ok(stranger.closed, 'a wrong password got in')
  await assert.rejects(fetch(`http://127.0.0.1:${port}`))
})

test('the job ends when the door closes', async (t) => {
  const { door, job } = await openSite(t)
  door.close()
  assert.deepEqual(await once(job, 'exit'), [1, null])
})
