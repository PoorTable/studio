import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { text } from 'node:stream/consumers'
import { test, type TestContext } from 'node:test'
import { RELAY } from '../src/policy.ts'
import { listen } from './helpers.ts'

/** Runs the relay the way a Linux job does, with a stand-in for the sandbox's proxy. */
async function relayed(t: TestContext, command: string[], allowed = true) {
  const target = await listen(t, createServer((_, response) => response.end('hello')))
  const asked: string[] = []
  const proxy = createServer().on('connect', (request, socket) => {
    asked.push(`${request.url} ${Buffer.from(request.headers['proxy-authorization']!.split(' ')[1]!, 'base64')}`)
    if (!allowed) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    socket.write('HTTP/1.1 200 OK\r\n\r\n')
    const upstream = connect(target, '127.0.0.1')
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
    socket.pipe(upstream).pipe(socket)
  })
  const proxyPort = await listen(t, proxy)
  const free = createServer()
  const port = await listen(t, free)
  await new Promise((done) => free.close(done))
  const child = spawn(process.execPath, [RELAY, String(port), ...command.map((word) => word.replace('$PORT', String(port)))], {
    env: { PATH: process.env.PATH, HTTP_PROXY: `http://job%3D%3D:secret@localhost:${proxyPort}`, NODE_USE_ENV_PROXY: '1' },
  })
  const exited = new Promise<number | null>((done) => child.on('exit', done))
  const [stdout, stderr] = await Promise.all([text(child.stdout), text(child.stderr)])
  return { stdout, stderr, code: await exited, asked, port }
}

test('passes a connection on through the proxy, with its sign-in', async (t) => {
  const { stdout, stderr, asked, port } = await relayed(t, ['curl', '-s', '-m', '5', 'http://127.0.0.1:$PORT'])
  assert.equal(stdout, 'hello', stderr)
  assert.deepEqual(asked, [`127.0.0.1:${port} job==:secret`])
})

test('a connection that the proxy refuses ends', async (t) => {
  const { stdout, code } = await relayed(t, ['curl', '-s', '-m', '5', 'http://127.0.0.1:$PORT'], false)
  assert.equal(stdout, '')
  assert.equal(code, 52) // curl's "empty reply", at once and not after its five seconds.
})

test("ends the way the command ends, and says so when there isn't one", async (t) => {
  assert.equal((await relayed(t, ['sh', '-c', 'exit 7'])).code, 7)
  const missing = await relayed(t, ['no-such-program'])
  assert.equal(missing.code, 127)
  assert.match(missing.stderr, /no-such-program/)
})
