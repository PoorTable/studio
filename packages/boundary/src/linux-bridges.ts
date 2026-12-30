import { readdirSync, readFileSync } from 'node:fs'
import { signal } from './signal.ts'

/**
 * On Linux, the sandbox package runs a program next to a job that leads from a socket to its proxy. It's
 * outside the sandbox and doesn't end with it. The random name of the socket shows whose it is.
 */
export function endBridges(sockets: string[]): void {
  // Each connection has a copy of the program, and one may start while this looks.
  for (let looks = 0; looks < 5; looks++) {
    const found = readdirSync('/proc').filter((name) => /^\d+$/.test(name) && isBridge(name, sockets))
    if (found.length === 0) return
    for (const pid of found) signal(Number(pid), 'SIGKILL')
  }
}

function isBridge(pid: string, sockets: string[]): boolean {
  try {
    const given = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')
    return given.some((each) => sockets.some((socket) => each.startsWith(`UNIX-LISTEN:${socket},`)))
  } catch {
    return false // It has just ended.
  }
}
