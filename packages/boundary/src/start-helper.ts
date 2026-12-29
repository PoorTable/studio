import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Order, Report } from './helper.ts'
import { endLostJob } from './mac-jobs.ts'
import type { Refusal } from './refusals.ts'
import { signal } from './signal.ts'
import { tail } from './tail.ts'

const HELPER = join(import.meta.dirname, 'helper.ts')
/** Longer than a helper takes to end a stubborn job. */
const STOP_LIMIT_MS = 10_000

export interface HelperJob {
  /** The unique name of what it starts. */
  name: string
  /** Settles once nobody but the job can answer on its port. Only on Linux. */
  doorOpen: Promise<void>
  /** How the command ended, or null when it was stopped. Settles once nothing of it is left. */
  ended: Promise<number | null>
  stop(): void
  /** The end of what the command printed. Untrusted. */
  output(): string
  refusals(): Refusal[]
}

/**
 * Has a helper process of its own carry out one order. The helper ends the job. When it can't,
 * because it hangs or was killed, this process does.
 */
export function startHelper(order: Omit<Order, 'job'>, onOutput?: (text: string) => void): HelperJob {
  const job = randomUUID()
  const helper = fork(HELPER, {
    // Out of reach of Ctrl+C, which would end it before it has cleaned up. It ends when this process does.
    detached: true,
    // The sandbox package looks for files to protect in the folder that it runs in. This one has none.
    cwd: import.meta.dirname,
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })
  const output = tail(200_000)
  const errors = tail(2000)
  const refused: Refusal[] = []
  const door = Promise.withResolvers<void>()
  let result: { ended: number | null } | { failed: string } | undefined
  helper.on('message', (report: Report) => {
    if ('output' in report) {
      output.add(report.output)
      onOutput?.(report.output)
    } else if ('refused' in report) {
      refused.push(report.refused)
    } else if ('door' in report) {
      door.resolve()
    } else {
      result = report
    }
  })
  helper.stderr?.setEncoding('utf8').on('data', errors.add) // Missing when it couldn't start.
  let deadline: NodeJS.Timeout | undefined
  let hangs = false
  helper.on('exit', () => {
    clearTimeout(deadline)
    if (!result) signal(-helper.pid!, 'SIGKILL') // What the sandbox package runs next to it.
  })
  const closed = new Promise<void>((resolve, reject) => {
    helper.on('error', reject)
    helper.on('close', () => resolve()) // After the last message, unlike 'exit'.
  })
  const ended = closed.then(async () => {
    if (result && 'ended' in result) return result.ended
    const problem = hangs ? '' : result?.failed ?? `Studio's helper stopped unexpectedly. ${errors.all()}`
    // On Linux the sandbox ends with the helper.
    if (process.platform === 'darwin') await endLostJob(job).catch(({ message }: Error) => { throw new Error(`${problem} ${message}`.trim()) })
    if (hangs) return null
    throw new Error(problem)
  })
  ended.catch(() => {})
  const stop = () => {
    if (helper.exitCode !== null || helper.signalCode !== null) return
    if (helper.connected) helper.send('stop', () => {})
    deadline ??= setTimeout(() => {
      hangs = true
      helper.kill('SIGKILL')
    }, STOP_LIMIT_MS)
  }
  if (helper.connected) helper.send({ ...order, job } satisfies Order, () => {}) // If it has gone, 'close' says so.
  return { name: job, doorOpen: door.promise, ended, stop, output: output.all, refusals: () => [...refused] }
}
