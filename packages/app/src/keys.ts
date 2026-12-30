// The user's keys. In the file they're encrypted, and only the system's own key store can open them.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { KEY_MODELS, type SavedKeys } from './channel.ts'

/** The system's safe place. `vault.ts` has the real one. */
export interface Vault {
  /** Null when this computer offers no safe place. */
  lock(text: string): Promise<Buffer | null>
  /** Throws when the system doesn't open it. */
  unlock(locked: Buffer): Promise<string>
}

/** What the page is told about a key that wasn't taken. It never repeats the key. */
export const NOT_A_KEY = 'That doesn\'t look like a key. Copy the whole key again, without anything around it.'

export interface KeyStore {
  /** Reads the file. Asks the system only if there's a key in it. */
  open(): Promise<void>
  /** Returns why it wasn't kept, or null. */
  save(model: string, key: string): Promise<string | null>
  remove(model: string): void
  /** Everything, for the engine. */
  all(): SavedKeys
}

export function openKeys(file: string, vault: Vault): KeyStore {
  const locked = readFile(file)
  const now: SavedKeys = {}

  function write(): void {
    if (Object.keys(locked).length === 0) return rmSync(file, { force: true })
    writeFileSync(`${file}.new`, `${JSON.stringify(locked, null, 2)}\n`, { mode: 0o600 })
    renameSync(`${file}.new`, file)
  }

  return {
    async open() {
      for (const [model, text] of Object.entries(locked)) {
        try {
          now[model] = { key: await vault.unlock(Buffer.from(text, 'base64')), state: 'saved' }
        } catch {
          // It stays in the file, because the user may allow it next time.
          now[model] = { key: null, state: 'locked' }
        }
      }
    },
    async save(model, given) {
      const key = given.trim()
      // The name of a variable, as ANTHROPIC_API_KEY=…, belongs in a terminal.
      if (!/^[\x21-\x7e]{16,1000}$/.test(key) || /^[A-Z]+_[A-Z0-9_]+(=|$)/.test(key)) return NOT_A_KEY
      const box = await vault.lock(key).catch(() => null)
      delete locked[model] // An older one mustn't come back after the next start.
      if (box) locked[model] = box.toString('base64')
      let isKept = box !== null
      try {
        write()
      } catch {
        isKept = false
      }
      now[model] = { key, state: isKept ? 'saved' : 'until-quit' }
      return null
    },
    remove(model) {
      delete now[model]
      delete locked[model]
      write()
    },
    all: () => ({ ...now }),
  }
}

function readFile(file: string): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return Object.fromEntries(Object.entries(Object(kept)).filter((each): each is [string, string] => KEY_MODELS.includes(each[0]) && typeof each[1] === 'string'))
  } catch {
    return {}
  }
}
