// Windows besides Studio's own: a generated website, or something from an app's report. Neither gets anything from Studio.
import { BrowserWindow, session, shell, type Session, type WebPreferences } from 'electron'
import { fromSite, type Opening } from './addresses.ts'
import type { AppPlace } from './channel.ts'
import { limit, setRules } from './fence.ts'
import { answerProof, PROOF_SCHEME, proofAddress } from './proof-files.ts'
import { STATUS, STATUS_HEADERS, STATUS_SCHEME, statusPage } from './status-page.ts'

export const SAFE = { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, devTools: false, safeDialogs: true, spellcheck: process.platform === 'darwin' } satisfies WebPreferences
const SIZE = { width: 1280, height: 860, minWidth: 360, minHeight: 320 }

/** Chromium's code for a page that another address replaced while it loaded. */
const REPLACED = -3
const siteOf = (port: number) => `http://localhost:${port}`

export interface Views {
  openSite(port: number): Promise<void>
  openProof(app: AppPlace, file: string[]): void
  closeAll(): void
}

/** `apps` asks the engine, so only what belongs to an app of Studio's opens. `isQuiet` keeps new windows in the background. */
export function viewsFor(apps: () => Promise<AppPlace[]>, isQuiet: boolean): Views {
  const open = new Map<string, BrowserWindow>()
  const sessions = new Map<string, Session>()

  const proofs = session.fromPartition('proof')
  limit(proofs, ['fullscreen'], 'never')
  proofs.protocol.handle(PROOF_SCHEME, (request) => answerProof(request, apps))

  function show(key: string, title: string, url: string, webPreferences: WebPreferences): BrowserWindow {
    const window = new BrowserWindow({ ...SIZE, title, show: !isQuiet, backgroundColor: '#ffffff', webPreferences: { ...SAFE, ...webPreferences } })
    open.set(key, window)
    window.on('closed', () => open.delete(key))
    // What is shown can't give itself another name, such as Studio's.
    window.on('page-title-updated', (event) => event.preventDefault())
    window.loadURL(url).catch(() => {})
    return window
  }

  /** Brings a window forward that is open already. */
  function shown(key: string): BrowserWindow | undefined {
    const window = open.get(key)
    if (window?.isMinimized()) window.restore()
    if (!isQuiet) window?.show()
    return window
  }

  /** The session of one app's website. It lasts until Studio quits. */
  function sessionOf({ id, name }: AppPlace): Session {
    const known = sessions.get(id)
    if (known) return known
    const own = session.fromPartition(`site-${id}`)
    limit(own, ['clipboard-sanitized-write'], 'ask')
    const gone = statusPage({ title: `${name} isn't running right now`, text: 'Open it again from Studio once its preview is back.' })
    own.protocol.handle(STATUS_SCHEME, () => new Response(gone, { headers: STATUS_HEADERS }))
    sessions.set(id, own)
    return own
  }

  return {
    async openSite(port) {
      const app = (await apps()).find(({ site }) => site === port)
      if (!app) return
      const key = `site ${app.id}`
      const known = shown(key)
      if (known) {
        if (URL.parse(known.webContents.getURL())?.origin !== siteOf(port)) known.loadURL(siteOf(port)).catch(() => {})
        return
      }
      // Each app has cookies of its own, because the next preview may get the port of another app.
      const { webContents } = show(key, app.name, siteOf(port), { session: sessionOf(app) })
      const site = () => URL.parse(webContents.getURL())?.origin ?? ''
      setRules(webContents, {
        mayGo: (url) => fromSite(url, site())?.open === 'here',
        opens(url, isClick) {
          const opening = fromSite(url, site())
          if (opening?.open === 'here') webContents.loadURL(opening.url).catch(() => {})
          else openOutside(opening, isClick)
        },
      })
      webContents.on('did-fail-load', async (_event, code, _text, url, isMainFrame) => {
        const failed = URL.parse(url)
        if (!isMainFrame || code === REPLACED || failed?.hostname !== 'localhost') return
        // A preview moves to another port with each finished part.
        const now = (await apps()).find(({ id }) => id === app.id)?.site
        if (webContents.isDestroyed()) return
        const isMoved = now && siteOf(now) !== failed.origin
        webContents.loadURL(isMoved ? siteOf(now) + failed.pathname + failed.search : STATUS).catch(() => {})
      })
    },
    openProof(app, file) {
      const url = proofAddress(app.id, file)
      if (shown(url)) return
      const window = show(url, `${app.name}: ${file.at(-1) === 'index.html' ? 'report' : file.at(-1)}`, url, { partition: 'proof', javascript: false })
      setRules(window.webContents, { mayGo: (to) => to.startsWith(proofAddress(app.id, [''])), opens() {} })
    },
    closeAll() {
      for (const window of open.values()) window.destroy()
    },
  }
}

/** Another website or a mail, in the user's own programs. */
export function openOutside(opening: Opening | null, isClick: boolean): void {
  if (opening?.open === 'browser' && isClick) void shell.openExternal(opening.url).catch(() => {})
}
