// How the browser gets into a Linux job, which has a network of its own that nothing can connect to.
// The relay inside the job calls here through the sandbox's proxy, and all visitors then go in over
// that one connection. It carries HTTP/2, which keeps them apart and says when each is done. A
// connection for each visitor would lose the end of long answers: when the job's side closes first,
// the proxy drops what it hasn't passed on yet.
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { connect, type ClientHttp2Session } from 'node:http2'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { bothWays } from './both-ways.ts'

export interface Door {
  /** Where the relay calls. */
  port: number
  /** Only the relay knows it, so no other program on this computer can answer for the job. */
  password: string
  close(): void
}

/** Listens for the browser on `port` of this computer, and only there. */
export async function openDoor(port: number): Promise<Door> {
  const password = randomBytes(16).toString('hex')
  const sockets = new Set<Socket>()
  const keep = (socket: Socket) => sockets.add(socket.on('error', () => {}).on('close', () => sockets.delete(socket)))
  let job: ClientHttp2Session | undefined

  const back = createServer((line) => {
    keep(line)
    line.on('readable', function check() {
      const said = line.read(password.length) as Buffer | null
      if (!said) return
      line.off('readable', check)
      if (job || said.toString() !== password) return line.destroy()
      job = connect('http://job', { createConnection: () => line, settings: { enablePush: false } }).on('error', () => {})
    })
  })
  const front = createServer({ allowHalfOpen: true }, (visitor) => {
    keep(visitor)
    if (!job || job.closed || job.destroyed) visitor.destroy()
    else bothWays(visitor, job.request({ ':method': 'CONNECT', ':authority': 'job' }))
  })
  const close = () => {
    for (const server of [front, back]) server.close()
    for (const socket of sockets) socket.destroy()
  }
  try {
    await Promise.all([once(front.listen(port, '127.0.0.1'), 'listening'), once(back.listen(0, '127.0.0.1'), 'listening')])
  } catch (error) {
    close()
    throw error
  }
  return { port: (back.address() as AddressInfo).port, password, close }
}
