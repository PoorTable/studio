/** Something a job tried and wasn't allowed to do. */
export interface Refusal {
  kind: 'network' | 'file' | 'permission'
  target: string
  /** ISO time of the first try. */
  at: string
}

/** A job can try as many things as it likes, with names as long as it likes. */
const MOST = 500
const LONGEST = 1000

/** Keeps each of the first refusals once, with the time of its first try, and passes it on to `onNew`. */
export function refusalList(onNew?: (refusal: Refusal) => void) {
  const seen = new Map<string, Refusal>()
  return {
    add(kind: Refusal['kind'], wanted: string, at = new Date().toISOString()): void {
      const target = wanted.slice(0, LONGEST)
      const key = `${kind} ${target}`
      if (seen.has(key) || seen.size === MOST) return
      const refusal = { kind, target, at }
      seen.set(key, refusal)
      onNew?.(refusal)
    },
    all: () => [...seen.values()],
  }
}
