import { weight } from './words.ts'

export interface Words { title: Set<string>; body: Set<string> }

/** How much of the query an entry answers to. Words of its title count twice. */
export function overlap(query: string[], entry: Words): { words: number; score: number } {
  let words = 0
  let score = 0
  for (const word of query) {
    const inTitle = entry.title.has(word)
    if (!inTitle && !entry.body.has(word)) continue
    words += 1
    score += weight(word) * (inTitle ? 2 : 1)
  }
  return { words, score }
}
