import { setTimeout as wait } from 'node:timers/promises'
import { processesOf } from './mac-jobs.ts'
import type { Policy } from './policy.ts'
import { answers, freePort, listeners } from './ports.ts'
import type { Refusal } from './refusals.ts'
import { startHelper, type HelperJob } from './start-helper.ts'

/**
 * Runs a command in limits of its own, next to any other. Returns once everything it started has
 * ended. The folders of two jobs that run at the same time must not lie in each other.
 *
 * `code` is null when it didn't end by itself. `output` is the end of what it printed. Untrusted.
 * Throws the signal's reason when cancelled.
 */
export async function runConfined(policy: Policy, command: string[], { env = {}, timeLimitMs, signal, onOutput }: {
  env?: Record<string, string>
  /** Includes the time it takes to set up the limits. */
  timeLimitMs?: number
  signal?: AbortSignal
  onOutput?(text: string): void
} = {}): Promise<{ code: number | null; timedOut: boolean; output: string; refusals: Refusal[] }> {
  signal?.throwIfAborted()
  const job = startHelper({ policy, command, env }, onOutput)
  let isLate = false
  const timer = timeLimitMs === undefined ? undefined : setTimeout(() => {
    isLate = true
    job.stop()
  }, timeLimitMs)
  signal?.addEventListener('abort', job.stop)
  try {
    const code = await job.ended
    signal?.throwIfAborted()
    return { code, timedOut: isLate && code === null, output: job.output(), refusals: job.refusals() }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', job.stop)
  }
}

/**
 * Starts a server in limits of its own that this computer's browser can open. It has to listen on
 * 127.0.0.1 and on the port it's given. Returns once it answers.
 *
 * `ended` settles when it ends for any reason, with the end of what it printed, and `printed` has that at any time. Untrusted.
 */
export async function serveConfined(policy: Policy, command: (port: number) => string[], { env = {}, signal, readyWithinMs = 60_000 }: {
  env?: Record<string, string>
  signal?: AbortSignal
  /** How long it may take until it answers. */
  readyWithinMs?: number
} = {}): Promise<{ url: string; ended: Promise<string>; printed(): string; stop(): Promise<void>; refusals(): Refusal[] }> {
  const port = await freePort(undefined, signal)
  signal?.throwIfAborted()
  const job = startHelper({ policy, command: command(port), env, port })
  signal?.addEventListener('abort', job.stop)
  const ended = job.ended.then(job.output, (error: Error) => `${job.output()}\n${error.message}`)
  void ended.then(() => signal?.removeEventListener('abort', job.stop))
  const stop = async () => {
    job.stop()
    await ended
  }

  const waiting = new AbortController()
  const problem = await Promise.race([
    readiness(job, port, waiting.signal),
    job.ended.then(() => 'The server ended before it answered.', (error: Error) => error.message),
    wait(readyWithinMs, `The server didn't answer within ${readyWithinMs / 1000} seconds.`, waiting),
  ]).catch((error: Error) => error.message)
  waiting.abort()
  if (problem === null && !signal?.aborted) return { url: `http://127.0.0.1:${port}`, ended, printed: job.output, stop, refusals: job.refusals }
  await stop()
  signal?.throwIfAborted()
  const printed = job.output().trim().slice(-4000)
  throw new Error(printed ? `${problem} It printed:\n${printed}` : problem!)
}

/** Returns once something answers on the job's port, with what is wrong with it. */
async function readiness(job: HelperJob, port: number, signal: AbortSignal): Promise<string | null> {
  if (process.platform === 'linux') await job.doorOpen
  await answers(port, signal)
  if (process.platform === 'linux') return null // Nothing outside the job can reach it, or answer for it.
  const found = await listeners(port)
  const own = await processesOf(job.name, found.map(({ pid }) => pid))
  if (found.length === 0 || found.some(({ pid }) => !own.includes(pid))) return `Another program on this computer took port ${port}. Try again.`
  if (found.some(({ address }) => address !== '127.0.0.1' && address !== '[::1]')) return 'Other computers can reach the server. It has to listen on 127.0.0.1 only.'
  return null
}
