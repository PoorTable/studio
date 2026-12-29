// What the page gets to see of Studio's state.
import type { AppState, AppSummary } from '@studio/project'
import { homedir } from 'node:os'
import { provenRequirements } from '../browser/results.ts'
import type { Card, PageApp } from '../browser/types.ts'

export function cardOf(summary: AppSummary, app: AppState | undefined): Card {
  const { id, name, step, running, needsYou } = summary
  const direction = app?.look?.proposal.directions[app.look.approved ?? 0]
  return {
    id, name, step, running, needsYou,
    waitingFor: app?.waiting?.for ?? null,
    parts: app && app.tasks.length > 0 ? { done: app.tasks.filter(({ status }) => status === 'done').length, all: app.tasks.length } : null,
    proven: app?.brief ? { done: provenRequirements(app.brief, app.tasks), all: app.brief.requirements.length } : null,
    look: direction ? { background: direction.colors.background, primary: direction.colors.primary, accent: direction.colors.accent, corners: direction.corners } : null,
  }
}

export function pageApp(app: AppState, ownPort: number): PageApp {
  return {
    ...app,
    folder: app.folder.startsWith(`${homedir()}/`) ? `~${app.folder.slice(homedir().length)}` : app.folder,
    preview: app.preview === null ? null : siteAddress(app.preview, ownPort),
    look: app.look && { ...app.look, pages: app.look.pages.map((page) => siteAddress(page, ownPort)) },
  }
}

/**
 * The address for a generated site, or null when it isn't one on this computer. Always under the name `localhost`:
 * cookies are shared between ports, and under `127.0.0.1` the site would receive the page's own.
 */
export function siteAddress(address: string, ownPort: number): string | null {
  const url = URL.parse(address)
  if (!url || url.protocol !== 'http:' || url.username || url.password) return null
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.port === '' || Number(url.port) === ownPort) return null
  url.hostname = 'localhost'
  return url.href
}
