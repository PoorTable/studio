import { weight } from './words.ts'
import type { Entry } from './search-index.ts'

/**
 * How much of the query an entry answers to. Words of its title count twice. Words quoted in the same
 * order count as one more word shared: an error message often has only one telling word.
 */
export function overlap(query: string[], entry: Entry, quoted: boolean): { words: number; score: number } {
  let words = 0
  let score = 0
  for (const word of query) {
    const inTitle = entry.title.includes(word)
    if (!inTitle && !entry.body.includes(word)) continue
    words += 1
    score += weight(word) * (inTitle ? 2 : 1)
  }
  return { words: quoted && words > 0 ? words + 1 : words, score }
}
