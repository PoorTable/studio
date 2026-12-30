/** What Studio's own window offers the page. A browser has none of it. */
interface StudioApp {
  showFolder(app: string): Promise<void>
  openReport(app: string): Promise<void>
  /** Returns why the key wasn't taken, or null. There's no way to read one. */
  saveKey(model: string, key: string): Promise<string | null>
  removeKey(model: string): Promise<null>
}

export const studioApp = (globalThis as { studioApp?: StudioApp }).studioApp ?? null
