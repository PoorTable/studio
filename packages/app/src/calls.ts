// What Studio's page may ask of the app. `preload.cts` offers exactly these, and each call is checked here.
import { isAppId } from './addresses.ts'
import type { AppPlace } from './channel.ts'

export const CALLS = ['show-folder', 'open-report'] as const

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

/** Every call names one app. Null when this isn't one that Studio has. */
export function appOf(given: unknown[], apps: AppPlace[]): AppPlace | null {
  const [id] = given
  return given.length === 1 && isAppId(id) ? apps.find((app) => app.id === id) ?? null : null
}
