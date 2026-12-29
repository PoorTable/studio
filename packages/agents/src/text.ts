import { stripVTControlCharacters } from 'node:util'

/** Shorter values also occur in normal words, and hiding those would garble the text. */
const SHORTEST_SECRET = 8

/** Replaces every secret in `text`, longest first in case one contains another. */
export function redact(text: string, secrets: string[]): string {
  return secrets
    .filter((secret) => secret.length >= SHORTEST_SECRET)
    .toSorted((a, b) => b.length - a.length)
    .reduce((result, secret) => result.replaceAll(secret, '[hidden]'), text)
}

/** Agents write this text, so drop anything that could move the cursor or recolor a terminal. */
export function plainText(text: string): string {
  return stripVTControlCharacters(text).replace(/[^\P{Cc}\n\t]/gu, '')
}
