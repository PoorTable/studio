/** What Studio's own window offers the page. A browser has none of it. */
interface StudioApp {
  showFolder(app: string): Promise<void>
  openReport(app: string): Promise<void>
}

export const studioApp = (globalThis as { studioApp?: StudioApp }).studioApp ?? null
