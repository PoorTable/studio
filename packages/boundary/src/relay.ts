// Runs inside a Linux job, which has a network of its own: `node relay.ts 5001,5002 <command>`.
// Opens the ports that the job may reach on this computer, passes connections on through the
// sandbox's proxy and starts the command. The proxy decides, so this opens nothing by itself.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { Agent, request } from 'node:http'
import { createServer, type Socket } from 'node:net'

const [ports = '', program = '', ...args] = process.argv.slice(2)
const proxy = new URL(process.env.HTTP_PROXY!)
const login = Buffer.from([proxy.username, proxy.password].map(decodeURIComponent).join(':')).toString('base64')
const agent = new Agent() // Without this, Node would ask the proxy for the way to the proxy.

function passOn(from: Socket, port: number): void {
  from.on('error', () => from.destroy())
  request({
    host: proxy.hostname, port: proxy.port, agent,
    method: 'CONNECT', path: `127.0.0.1:${port}`, headers: { 'proxy-authorization': `Basic ${login}` },
  }).on('error', () => from.destroy()).on('connect', ({ statusCode }, to: Socket, first: Buffer) => {
    if (statusCode !== 200) {
      from.destroy()
      to.destroy()
      return
    }
    to.on('error', () => from.destroy()).on('close', () => from.destroy())
    from.on('close', () => to.destroy())
    from.write(first)
    from.pipe(to).pipe(from)
  }).end()
}

for (const port of ports.split(',').map(Number)) {
  await once(createServer((socket) => passOn(socket, port)).listen(port, '127.0.0.1'), 'listening')
}
spawn(program, args, { stdio: 'inherit' })
  .on('error', ({ message }) => {
    console.error(message)
    process.exit(127)
  })
  .on('exit', (code) => process.exit(code ?? 1))
