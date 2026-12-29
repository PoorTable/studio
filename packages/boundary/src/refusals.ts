/** Something a job tried and wasn't allowed to do. */
export interface Refusal {
  kind: 'network' | 'file' | 'permission'
  target: string
  /** ISO time of the first try. */
  at: string
}

/** Keeps each refusal once, with the time of its first try. */
export function refusalList() {
  const seen = new Map<string, Refusal>()
  return {
    add(kind: Refusal['kind'], target: string, at = new Date().toISOString()): void {
      const key = `${kind} ${target}`
      if (!seen.has(key)) seen.set(key, { kind, target, at })
    },
    all: () => [...seen.values()],
  }
}
