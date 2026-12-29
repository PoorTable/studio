/**
 * Runs `work`, and tells it to stop on Ctrl+C, when the terminal closes or when nobody reads the
 * output any more. Returns null then, once `work` has cleaned up. An error that nobody caught
 * stops it the same way and is thrown afterwards, because ending at once would leave the agent running.
 */
export async function untilInterrupted<T>(work: (signal: AbortSignal) => Promise<T>, says = 'Stopping the agent…'): Promise<T | null> {
  const interrupted = new AbortController()
  let crash: { error: unknown } | undefined
  const onSignal = () => {
    if (!interrupted.signal.aborted) console.error(`\n${says}`)
    interrupted.abort()
  }
  const onCrash = (error: unknown) => {
    crash ??= { error }
    interrupted.abort()
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
  for (const signal of signals) process.on(signal, onSignal)
  process.on('uncaughtException', onCrash)
  process.stdout.on('error', onSignal)
  try {
    const result = await work(interrupted.signal)
    if (crash) throw crash.error
    return interrupted.signal.aborted ? null : result
  } finally {
    for (const signal of signals) process.off(signal, onSignal)
    process.off('uncaughtException', onCrash)
    process.stdout.off('error', onSignal)
  }
}
