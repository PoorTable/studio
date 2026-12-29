// Runs one command inside limits. The sandbox package holds one set of limits per process, so
// `confined.ts` starts this program once for every command and sends it an order. It ends the
// command and everything the command started when Studio says so, and also when Studio is gone.
import { openBoundary } from './boundary.ts'
import { openDoor } from './door.ts'
import type { Policy } from './policy.ts'
import type { Refusal } from './refusals.ts'

export interface Order {
  /** A unique name for what this starts. */
  job: string
  policy: Policy
  command: string[]
  env: Record<string, string>
  /** For a server that the browser can open. */
  port?: number
}

export type Report =
  /** Nobody else can answer on the port now. Only on Linux. */
  | { door: 'open' }
  | { output: string }
  | { refused: Refusal }
  /** How the command ended. Null when it was stopped. */
  | { ended: number | null }
  | { failed: string }

/** Returns once it's sent, so a job that prints a lot has to wait for Studio. */
const report = (news: Report) => new Promise<void>((done) => process.send!(news, () => done()))

const ordered = Promise.withResolvers<Order>()
const stopped = Promise.withResolvers<null>()
let isStopped = false
let crash: { error: unknown } | undefined
const stop = () => {
  isStopped = true
  stopped.resolve(null)
}
process.on('message', (message: Order | 'stop') => (message === 'stop' ? stop() : ordered.resolve(message)))
process.on('disconnect', stop)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, stop)
process.on('uncaughtException', (error) => {
  crash ??= { error }
  stop()
})

try {
  const order = await Promise.race([ordered.promise, stopped.promise])
  const code = order && await carryOut(order)
  if (crash) throw crash.error
  await report({ ended: code })
} catch (error) {
  await report({ failed: error instanceof Error ? error.message : String(error) })
}
process.exit()

async function carryOut({ job, policy, command, env, port }: Order): Promise<number | null> {
  const door = port !== undefined && process.platform === 'linux' ? await openDoor(port) : undefined
  try {
    if (door) await report({ door: 'open' })
    const boundary = await openBoundary({ ...policy, ...(port !== undefined && { serves: { port, door } }) }, (refused) => void report({ refused }))
    try {
      if (isStopped) return null
      const child = await boundary.start(command, env, job)
      child.stdin.end()
      const heard = Promise.all([child.stdout, child.stderr].map(async (channel) => {
        for await (const output of channel.setEncoding('utf8')) await report({ output })
      }))
      heard.catch(() => {})
      const result = await Promise.race([child.exited, stopped.promise])
      await child.stop()
      // What the command left running held its output open. Now it's closed, unless something got away.
      await Promise.race([heard, new Promise((done) => setTimeout(done, 5000))])
      return result && result.code
    } finally {
      await boundary.close()
    }
  } finally {
    door?.close()
  }
}
