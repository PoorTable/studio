import { stripVTControlCharacters } from 'node:util'

const MOST = 30
const LONGEST = 600

/** Failures as the next agent gets them: one line each, no line twice, and not too many. */
export function shortList(failures: string[]): string[] {
  const lines = [...new Set(failures.map((each) => short(each)))]
  return lines.length <= MOST ? lines : [...lines.slice(0, MOST - 1), `And ${lines.length - MOST + 1} more.`]
}

/** One line that can't control a terminal. */
export function short(text: string, longest = LONGEST): string {
  const line = stripVTControlCharacters(text).replaceAll(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
  return line.length <= longest ? line : `${line.slice(0, longest - 1)}…`
}
