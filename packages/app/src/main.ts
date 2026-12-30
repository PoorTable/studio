// Studio as an app: one window that shows Studio's page, and the engine as a process of its own.
import { app, BrowserWindow, ipcMain, powerMonitor, protocol, screen, session, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fromPage, mayFrame, staysInPage } from './addresses.ts'
import type { AppPlace } from './channel.ts'
import { appOf, CALLS, isAllowed, keyOf } from './calls.ts'
import { startEngine, type EngineProcess } from './engine-process.ts'
import { guardEveryWindow, limit, setRules, useClick } from './fence.ts'
import { openKeys } from './keys.ts'
import { setMenu } from './menu.ts'
import { placeFor, SMALLEST_SIZE } from './place.ts'
import { PROOF_SCHEME } from './proof-files.ts'
import { AGAIN, STATUS, STATUS_HEADERS, STATUS_SCHEME, statusPage, type Status } from './status-page.ts'
import { noVault, systemVault } from './vault.ts'
import { openOutside, SAFE, viewsFor, type Views } from './views.ts'

const home = resolve(process.env.STUDIO_HOME || join(homedir(), '.studio'))
const own = (path: string) => join(process.resourcesPath, path)
const [PLACE, LOG] = [join(home, 'window.json'), join(home, 'app.log')]
/** Starts without coming to the front, for example when the computer starts. A click on its icon shows it. */
const isQuiet = process.argv.includes('--background')

mkdirSync(home, { recursive: true, mode: 0o700 })
app.setPath('userData', join(home, 'window'))
// It would let every program on this computer act in the window.
app.commandLine.removeSwitch('remote-debugging-port')
app.enableSandbox()
protocol.registerSchemesAsPrivileged([
  { scheme: STATUS_SCHEME, privileges: { standard: true, secure: true } },
  { scheme: PROOF_SCHEME, privileges: { standard: true, secure: true, stream: true } },
])
guardEveryWindow()

const keys = openKeys(join(home, 'keys.json'), process.argv.includes('--no-keychain') ? noVault : systemVault)
let engine: EngineProcess | undefined
let views: Views
let window: BrowserWindow
/** Where Studio's page is served, and its newest one-time address. */
let page: { origin: string; address: string } | null = null
let status: Status = { title: 'Opening Studio', isBusy: true }
let leaving: 'not' | 'stopping' | 'now' = 'not'

function openWindow(): void {
  const pages = session.fromPartition('persist:studio')
  limit(pages, ['fullscreen'], 'never')
  pages.protocol.handle(STATUS_SCHEME, (request) => (request.url === `${STATUS}font.woff2`
    ? new Response(readFileSync(own('studio/node_modules/@studio/page/fonts/instrument-sans-latin.woff2')), { headers: { 'content-type': 'font/woff2' } })
    : new Response(statusPage(status), { headers: STATUS_HEADERS })))
  views = viewsFor(async () => await engine?.apps() ?? [], isQuiet)

  const { maximized, ...place } = placeFor(existsSync(PLACE) ? readFileSync(PLACE, 'utf8') : null, [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map(({ workArea }) => workArea))
  window = new BrowserWindow({
    ...place, minWidth: SMALLEST_SIZE.width, minHeight: SMALLEST_SIZE.height, show: false, title: 'Studio', backgroundColor: '#ffffff', icon: process.platform === 'linux' ? own('icon.png') : undefined,
    // The page goes up to the upper edge, with the window's buttons above its strip of apps.
    ...(process.platform === 'darwin' && { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 9, y: 12 } }),
    webPreferences: { ...SAFE, session: pages, preload: join(import.meta.dirname, 'preload.cjs') },
  })
  if (!isQuiet) window.once('ready-to-show', () => (maximized ? window.maximize() : window.show())) // Both show it.
  setMenu(goTo)

  const { webContents } = window
  setRules(webContents, {
    mayGo: (url) => page !== null && staysInPage(url, page.origin),
    mayFrame,
    opens(url) {
      if (url === AGAIN && webContents.getURL() === STATUS) return engine ? openPage() : startStudio()
      const opening = page && fromPage(url, page.origin)
      if (opening?.open === 'site') void views.openSite(opening.port)
      else if (opening?.open === 'proof') void appCalled(opening.app).then((app) => app && views.openProof(app, opening.file))
      else if (opening && useClick(webContents)) openOutside(opening)
    },
  })
  // Going back would lead to an address that is used up, or to a message that isn't true any more.
  webContents.on('did-navigate', () => webContents.navigationHistory.clear())
  let crashed = -Infinity
  webContents.on('render-process-gone', () => {
    if (leaving !== 'not') return
    // Again and again would help nobody.
    const isOnce = performance.now() - crashed > 10_000
    crashed = performance.now()
    if (isOnce && page) openPage()
    else say({ title: 'Studio\'s window ran into a problem', text: 'Your apps go on working.', button: 'Open it again' })
  })
  window.on('close', (event) => {
    keepPlace()
    if (leaving === 'now') return
    event.preventDefault()
    if (process.platform !== 'darwin') app.quit()
    else if (leaving === 'not') hide()
  })
}

function startStudio(): void {
  say({ title: 'Opening Studio', isBusy: true })
  let wasOpen = false
  engine = startEngine({
    node: own('node/bin/node'), program: own('studio/node_modules/@studio/app/src/engine.js'), folder: home, log: LOG,
    env: { ...process.env, STUDIO_HOME: home }, keys: keys.all(),
    onAddress(address) {
      if (leaving !== 'not') return
      page = { origin: new URL(address).origin, address }
      if (!wasOpen) void forgetPreviews(page.origin).then(openPage)
      wasOpen = true
    },
    onEnd(problem) {
      engine = undefined
      page = null
      views.closeAll() // What they show has ended with it.
      if (leaving !== 'not') return
      const text = problem ?? `Your apps are still there, and go on from where they were. More is in ${LOG.replace(homedir(), '~')}`
      say({ title: wasOpen ? 'Studio stopped' : 'Studio can\'t start', text, button: wasOpen ? 'Start it again' : 'Try again' })
    },
  })
}

/** The next preview may get the address of another app's, and shouldn't find what that one has kept. */
const forgetPreviews = (origin: string) => session.fromPartition('persist:studio').clearData({ excludeOrigins: [origin] }).catch(() => {})

/** The first visit uses the address up. The engine sends the next one at once. */
const openPage = () => void (page && window.webContents.loadURL(page.address).catch(() => {}))

function say(now: Status): void {
  status = now
  window.webContents.loadURL(STATUS).catch(() => {}) // Another page may have come first.
}

/** Quitting stops every job first, and shows that. */
function leave(event: Electron.Event): void {
  if (leaving === 'now') return
  event.preventDefault()
  if (leaving === 'stopping') return
  leaving = 'stopping'
  views.closeAll()
  say({ title: 'Stopping Studio', text: 'Your apps go on from there next time.', isBusy: true })
  if (!isQuiet && !window.isVisible()) window.showInactive()
  void (engine?.stop() ?? Promise.resolve()).finally(() => {
    keepPlace()
    leaving = 'now'
    app.quit()
  })
}

function bringForward(): void {
  if (window.isMinimized()) window.restore()
  window.show()
}

/** On a Mac, a closed window only goes out of sight, and Studio goes on. */
function hide(): void {
  if (!window.isFullScreen()) return window.hide()
  window.once('leave-full-screen', () => window.hide()) // Otherwise an empty black screen stays.
  window.setFullScreen(false)
}

function keepPlace(): void {
  try {
    writeFileSync(PLACE, JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() }))
  } catch {
    // It opens in its usual place next time.
  }
}

function goTo(screen: string): void {
  bringForward()
  if (page && staysInPage(window.webContents.getURL(), page.origin)) void window.webContents.executeJavaScript(`location.hash = ${JSON.stringify(screen)}`)
}

const appCalled = async (id: string): Promise<AppPlace | null> => appOf([id], await engine?.apps() ?? [])

for (const call of CALLS) {
  ipcMain.handle(call, async ({ sender, senderFrame }, ...given: unknown[]) => {
    const caller = { url: senderFrame?.url ?? null, isWindow: sender === window.webContents, isMainFrame: senderFrame?.parent === null }
    const mayCall = isAllowed(caller, page?.origin ?? null) && useClick(sender)
    if (call === 'save-key' || call === 'remove-key') {
      const about = mayCall ? keyOf(call, given) : null
      if (!about) throw new Error('Studio doesn\'t do this.')
      return about.key === null ? removeKey(about.model) : saveKey(about.model, about.key)
    }
    const called = mayCall ? appOf(given, await engine?.apps() ?? []) : null
    if (!called) throw new Error('Studio doesn\'t do this.')
    if (call === 'open-report') views.openProof(called, ['index.html'])
    // Shown in the folder around it, not opened. An agent could make the folder look like a program.
    else shell.showItemInFolder(called.folder)
  })
}

/** Returns what is wrong with it, or null. What it returns and throws goes to the page and into logs, so it never holds the key. */
async function saveKey(model: string, key: string): Promise<string | null> {
  const problem = await keys.save(model, key)
  if (problem === null) await engine?.useKeys(keys.all())
  return problem
}

async function removeKey(model: string): Promise<null> {
  keys.remove(model)
  await engine?.useKeys(keys.all())
  return null
}

// Without waiting here: Electron gets ready only once this file has run to its end.
if (app.requestSingleInstanceLock()) void app.whenReady().then(start)
else app.exit(0) // The other one comes to the front.

function start(): void {
  // The system is about to end everything, and mustn't wait. The engine stops by itself when this process is gone.
  powerMonitor.on('shutdown', () => { leaving = 'now' })
  openWindow()
  app.on('second-instance', bringForward)
  app.on('activate', bringForward)
  app.on('before-quit', leave)
  say(status)
  // The system may ask the user first whether Studio may open them.
  void keys.open().then(() => leaving === 'not' && startStudio())
}
