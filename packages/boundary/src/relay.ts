// Runs inside a Linux job, which has a network of its own: `node relay.ts 5001,5002 <command>`.
// Opens the ports that the job may reach on this computer, passes connections on through the
// sandbox's proxy and starts the command. The proxy decides, so this opens nothing by itself.
//
// With STUDIO_DOOR, it also lets the browser reach the job's own server. See `door.ts`.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { Agent, request } from 'node:http'
import { performServerHandshake } from 'node:http2'
import { connect, createServer, type Socket } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { bothWays } from './both-ways.ts'

const [ports = '', program = '', ...args] = process.argv.slice(2)
const { STUDIO_DOOR: door, ...env } = process.env
const proxy = new URL(process.env.HTTP_PROXY!)
const login = Buffer.from([proxy.username, proxy.password].map(decodeURIComponent).join(':')).toString('base64')
const agent = new Agent() // Without this, Node would ask the proxy for the way to the proxy.

/** Connects to a port of this computer. */
function reach(port: number): Promise<Socket> {
  const { promise, resolve, reject } = Promise.withResolvers<Socket>()
  request({
    host: proxy.hostname, port: proxy.port, agent,
    method: 'CONNECT', path: `127.0.0.1:${port}`, headers: { 'proxy-authorization': `Basic ${login}` },
  }).on('error', reject).on('connect', ({ statusCode }, socket: Socket, first: Buffer) => {
    if (statusCode === 200) {
      socket.unshift(first)
      resolve(socket)
    } else {
      socket.destroy()
      reject(new Error(`The sandbox's proxy answered ${statusCode}.`))
    }
  }).end()
  return promise
}

/** Keeps trying for five seconds, because the way to the proxy may still be opening. */
async function reachSoon(port: number, tries = 50): Promise<Socket> {
  try {
    return await reach(port)
  } catch (error) {
    if (tries === 1) throw error
    await wait(100)
    return reachSoon(port, tries - 1)
  }
}

/** Calls Studio's door, and takes every visitor that comes in there to the job's own server. */
async function answerDoor(server: number, back: number, password: string): Promise<void> {
  const line = await reachSoon(back)
  const hungUp = () => {
    console.error("The browser's way into this job has closed.")
    process.exit(1)
  }
  line.on('close', hungUp).write(password)
  performServerHandshake(line).on('error', hungUp).on('stream', (visitor) => {
    visitor.respond()
    bothWays(visitor, connect({ port: server, host: '127.0.0.1', allowHalfOpen: true }))
  })
}

for (const port of ports.split(',').filter(Boolean).map(Number)) {
  const listener = createServer(async (socket) => {
    socket.on('error', () => {}) // It may break before there's a way out.
    await reach(port).then((way) => bothWays(socket, way), () => socket.destroy())
  })
  await once(listener.listen(port, '127.0.0.1'), 'listening')
}
if (door) {
  const [server, back, password] = door.split(':')
  await answerDoor(Number(server), Number(back), password!)
}
spawn(program, args, { stdio: 'inherit', env })
  .on('error', ({ message }) => {
    console.error(message)
    process.exit(127)
  })
  .on('exit', (code) => process.exit(code ?? 1))
