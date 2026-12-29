import { request } from 'node:http'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'

/**
 * A port of this computer that nobody uses. Not one of those that systems give out at random:
 * a macOS job with servers of its own can reach those, and so another job's server.
 */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 12_000)
    if (!await isListening('127.0.0.1', port)) return port
  }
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

/** Whether a port also answers on this computer's address in its network, and not only on 127.0.0.1. */
export async function isOpenToOthers(port: number): Promise<boolean> {
  const addresses = Object.values(networkInterfaces()).flatMap((list) => list ?? [])
    .filter(({ internal, family }) => !internal && family === 'IPv4').map(({ address }) => address)
  return (await Promise.all(addresses.map((address) => isListening(address, port)))).includes(true)
}

function isListening(host: string, port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ host, port, timeout: 1000 })
    const finish = (answer: boolean) => {
      socket.destroy()
      done(answer)
    }
    socket.on('connect', () => finish(true)).on('error', () => finish(false)).on('timeout', () => finish(false))
  })
}
