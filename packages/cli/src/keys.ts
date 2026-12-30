import type { KeyState } from '@studio/project'

/** The keys that the user saved in the app. Without one, Studio runs from a terminal, where keys are in variables. */
export interface Keys {
  /** Null when there's none. `key` is null when the system doesn't open it. */
  of(model: string): { key: string | null; state: KeyState } | null
}

/** Variables that usually hold a key. Programs that need none don't get them. */
const HOLDS_KEY = /(^|_)(KEY|TOKEN|SECRET|PASSWORD)S?$/i

export function withoutKeys(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !HOLDS_KEY.test(name)))
}
