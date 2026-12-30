/** Keeps the last `limit` characters of a text that comes in pieces. */
export function tail(limit: number) {
  let text = ''
  return {
    add(piece: string): void {
      text += piece
      if (text.length > 2 * limit) text = text.slice(-limit) // Not for every piece, because it copies all of it.
    },
    all: () => text.slice(-limit),
  }
}
