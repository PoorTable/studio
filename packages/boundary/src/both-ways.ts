import { pipeline, type Duplex } from 'node:stream'

/** Passes everything on between two connections, in both directions. When one breaks, the other ends too. */
export function bothWays(one: Duplex, other: Duplex): void {
  const passOn = (from: Duplex, to: Duplex) => pipeline(from, to, (error) => {
    if (!error) return
    from.destroy()
    to.destroy()
  })
  passOn(one, other)
  passOn(other, one)
}
