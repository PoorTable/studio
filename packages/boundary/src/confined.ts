import { setTimeout as wait } from 'node:timers/promises'
import type { Policy } from './policy.ts'
import { answers, freePort, isOpenToOthers } from './ports.ts'
import type { Refusal } from './refusals.ts'
import { startHelper } from './start-helper.ts'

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
 * `ended` settles when it ends for any reason, with the end of what it printed. Untrusted.
 */
export async function serveConfined(policy: Policy, command: (port: number) => string[], { env = {}, signal, readyWithinMs = 60_000 }: {
  env?: Record<string, string>
  signal?: AbortSignal
  /** How long it may take until it answers. */
  readyWithinMs?: number
} = {}): Promise<{ url: string; ended: Promise<string>; stop(): Promise<void>; refusals(): Refusal[] }> {
  signal?.throwIfAborted()
  const port = await freePort()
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
    answers(port, waiting.signal).then(() => null),
    job.ended.then(() => 'The server ended before it answered.', (error: Error) => error.message),
    wait(readyWithinMs, `The server didn't answer within ${readyWithinMs / 1000} seconds.`, waiting),
  ]) ?? (await isOpenToOthers(port) ? 'Other computers can reach the server. It has to listen on 127.0.0.1 only.' : null)
  waiting.abort()
  if (problem === null && !signal?.aborted) return { url: `http://127.0.0.1:${port}`, ended, stop, refusals: job.refusals }
  await stop()
  signal?.throwIfAborted()
  const printed = job.output().trim().slice(-4000)
  throw new Error(printed ? `${problem} It printed:\n${printed}` : problem!)
}
