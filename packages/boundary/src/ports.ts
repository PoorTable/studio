import { execFile } from 'node:child_process'
import { request } from 'node:http'
import { connect } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

/** Only servers for the browser use these. A macOS job with servers of its own can't take or reach them. */
export const SERVER_PORTS = Array.from({ length: 1000 }, (_, i) => 20_000 + i)

/** One of these ports that nobody uses. */
export async function freePort(among = SERVER_PORTS, signal?: AbortSignal): Promise<number> {
  const start = Math.floor(Math.random() * among.length)
  for (const port of [...among.slice(start), ...among.slice(0, start)]) {
    signal?.throwIfAborted()
    // A browser may try either address for `localhost`. Not every computer has the second.
    if (await knock('127.0.0.1', port) === 'refused' && await knock('::1', port) !== 'open') return port
  }
  throw new Error(`There is no free port from ${among[0]} to ${among.at(-1)} on this computer. Close programs that use them and try again.`)
}

/** Returns once something on this port answers HTTP, whatever it says. */
export async function answers(port: number, signal: AbortSignal): Promise<void> {
  const ask = () => new Promise<boolean>((done) => {
    request({ host: '127.0.0.1', port, method: 'HEAD', agent: false, signal })
      .on('response', (response) => {
        response.destroy()
        done(true)
      })
      .on('error', () => done(false))
      .end()
  })
  while (!await ask()) await wait(100, undefined, { signal })
}

/** Which of the user's processes listen on this port of this Mac, and on which address, such as `127.0.0.1` or `*`. */
export async function listeners(port: number): Promise<{ pid: number; address: string }[]> {
  const { stdout } = await promisify(execFile)('/usr/sbin/lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpn'], { timeout: 10_000, killSignal: 'SIGKILL' })
    .catch((error) => {
      if (error.code === 1) return { stdout: '' } // There are none.
      throw new Error("Studio couldn't find out who uses a port.", { cause: error })
    })
  const found: { pid: number; address: string }[] = []
  let pid = 0
  for (const line of stdout.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    if (line.startsWith('n')) found.push({ pid, address: line.slice(1, line.lastIndexOf(':')) })
  }
  return found
}

function knock(host: string, port: number): Promise<'open' | 'refused' | 'unclear'> {
  return new Promise((done) => {
    const socket = connect({ host, port, timeout: 1000 })
    const finish = (answer: 'open' | 'refused' | 'unclear') => {
      socket.destroy()
      done(answer)
    }
    socket.on('connect', () => finish('open')).on('timeout', () => finish('unclear'))
      .on('error', ({ code }: NodeJS.ErrnoException) => finish(code === 'ECONNREFUSED' ? 'refused' : 'unclear'))
  })
}
