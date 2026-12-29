import { execFile } from 'node:child_process'

/** From here up, macOS gives ports out at random. People run their own servers on the ones below. */
const FIRST_RANDOM_PORT = 49_152

const NETWORK_RULES = '; Network\n'

/**
 * Lets a macOS job run servers on this computer and connect to them. The sandbox package can only
 * allow that together with every other server here, so this adds rules of its own to the command:
 * the job may connect to random ports, except those in `taken`. The package's rules come after
 * these and still open what the job was given, because the last rule that fits decides.
 *
 * macOS has no rule for a range of ports, and takes about five seconds to read one for each.
 */
export function allowOwnServers(command: string, taken: number[]): string {
  const parts = command.split(NETWORK_RULES)
  if (parts.length !== 2) throw new Error('The sandbox package writes its rules differently now, so Studio can\'t add to them.')
  const rules = [
    '(allow network-bind (local tcp "localhost:*"))',
    '(allow network-inbound (local tcp "localhost:*"))',
    `(let loop ((port ${FIRST_RANDOM_PORT})) (if (< port 65536) (begin (allow network-outbound (remote tcp (string-append "localhost:" (number->string port)))) (loop (+ port 1)))))`,
    ...taken.filter((port) => port >= FIRST_RANDOM_PORT).map((port) => `(deny network-outbound (remote tcp "localhost:${port}"))`),
  ]
  return parts.join(`${NETWORK_RULES}${rules.join('\n')}\n`)
}

/** Every port that some program on this Mac listens on, including the system's own. */
export async function takenPorts(): Promise<number[]> {
  const listing = await new Promise<string>((resolve, reject) => {
    execFile('/usr/sbin/netstat', ['-W', '-an', '-p', 'tcp'], { timeout: 10_000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(new Error("Studio couldn't find out which ports are in use.", { cause: error }))
      else resolve(stdout)
    })
  })
  // tcp4  0  0  127.0.0.1.5037  *.*  LISTEN
  const ports = listing.split('\n').filter((line) => /\sLISTEN\s*$/.test(line)).map((line) => Number(line.split(/\s+/)[3]?.split('.').at(-1)))
  return [...new Set(ports)]
}
