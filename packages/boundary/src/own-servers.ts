import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { addRules } from './mac-rules.ts'
import { SERVER_PORTS } from './ports.ts'

/** From here up, macOS gives ports out at random. People run their own servers on the ones below. */
const FIRST_RANDOM_PORT = 49_152

/**
 * Lets a macOS job run servers on this computer and connect to them. The sandbox package can only
 * allow that together with every other server here. With these rules, the job may connect to random
 * ports, except those in `taken`. The package's rules still open what the job was given. It can't
 * listen where the browser expects the servers of other jobs.
 *
 * macOS has no rule for a range of ports, and takes about five seconds to read one for each.
 */
export function allowOwnServers(command: string, taken: number[]): string {
  return addRules(command, [
    '(allow network-bind (local tcp "localhost:*"))',
    '(allow network-inbound (local tcp "localhost:*"))',
    `(let loop ((port ${SERVER_PORTS[0]})) (if (<= port ${SERVER_PORTS.at(-1)}) (begin (deny network-bind (local tcp (string-append "localhost:" (number->string port)))) (loop (+ port 1)))))`,
    `(let loop ((port ${FIRST_RANDOM_PORT})) (if (< port 65536) (begin (allow network-outbound (remote tcp (string-append "localhost:" (number->string port)))) (loop (+ port 1)))))`,
    ...taken.filter((port) => port >= FIRST_RANDOM_PORT).map((port) => `(deny network-outbound (remote tcp "localhost:${port}"))`),
  ])
}

/** Every port that some program on this Mac listens on, including the system's own. */
export async function takenPorts(): Promise<number[]> {
  const { stdout: listing } = await promisify(execFile)('/usr/sbin/netstat', ['-W', '-an', '-p', 'tcp'], { timeout: 10_000, maxBuffer: 64 * 1024 * 1024 })
    .catch((cause) => { throw new Error("Studio couldn't find out which ports are in use.", { cause }) })
  // tcp4  0  0  127.0.0.1.5037  *.*  LISTEN
  const ports = listing.split('\n').filter((line) => /\sLISTEN\s*$/.test(line)).map((line) => Number(line.split(/\s+/)[3]?.split('.').at(-1)))
  return [...new Set(ports)]
}
