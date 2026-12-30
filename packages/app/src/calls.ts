// What Studio's page may ask of the app. `preload.cts` offers exactly these, and each call is checked here.
import { isAppId } from './addresses.ts'
import { KEY_MODELS, type AppPlace } from './channel.ts'

export const CALLS = ['show-folder', 'open-report', 'save-key', 'remove-key'] as const

export interface Caller {
  /** Of the frame that calls. Null when it's gone. */
  url: string | null
  /** Whether it's Studio's main window. */
  isWindow: boolean
  isMainFrame: boolean
}

/** `page` is where Studio's page is served, or null while there is none. */
export function isAllowed({ url, isWindow, isMainFrame }: Caller, page: string | null): boolean {
  return isWindow && isMainFrame && page !== null && URL.parse(url ?? '')?.origin === page
}

/** These calls name one app. Null when this isn't one that Studio has. */
export function appOf(given: unknown[], apps: AppPlace[]): AppPlace | null {
  const [id] = given
  return given.length === 1 && isAppId(id) ? apps.find((app) => app.id === id) ?? null : null
}

/** A call about a key names one model, and to save one it brings the key. Null when it's anything else. */
export function keyOf(call: 'save-key' | 'remove-key', given: unknown[]): { model: string; key: string | null } | null {
  const [model, key] = given
  if (typeof model !== 'string' || !KEY_MODELS.includes(model)) return null
  if (call === 'remove-key') return given.length === 1 ? { model, key: null } : null
  return given.length === 2 && typeof key === 'string' && key.length <= 10_000 ? { model, key } : null
}
