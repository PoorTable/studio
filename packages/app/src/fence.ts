// Nothing that a window shows leads anywhere by itself. This holds for every window, also for one that nobody thought of.
import { app, Menu, type MenuItemConstructorOptions, type Session, type WebContents } from 'electron'

export interface Rules {
  mayGo(url: string): boolean
  /** `from` is what the frame shows already, when it wants to go on by itself. Null when the page around it decides. */
  mayFrame?(url: string, from: string | null): boolean
  /** An address that the window may not go to by itself, or that wants a window of its own. */
  opens(url: string): void
}

/** After this long, whatever happens isn't what the user clicked. */
const CLICK_MS = 1000
const CLICKS = ['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'touchEnd', 'gestureTap']

const rules = new WeakMap<WebContents, Rules>()
const clicks = new WeakMap<WebContents, number>()

export const setRules = (contents: WebContents, own: Rules) => void rules.set(contents, own)

/** Whether the user has just clicked. One click is good for one thing, or a site could do a hundred with it. */
export function useClick(contents: WebContents): boolean {
  const isClicked = performance.now() - (clicks.get(contents) ?? -Infinity) < CLICK_MS
  clicks.delete(contents)
  return isClicked
}

export function guardEveryWindow(): void {
  app.on('web-contents-created', (_event, contents) => {
    const opens = (url: string) => rules.get(contents)?.opens(url)
    const mayGo = ({ url, isMainFrame, frame, initiator }: Electron.Event<Electron.WebContentsWillFrameNavigateEventParams | Electron.WebContentsWillRedirectEventParams>) => {
      const own = rules.get(contents)
      if (isMainFrame) return own?.mayGo(url)
      return own?.mayFrame?.(url, initiator && initiator === contents.mainFrame ? null : frame?.url || initiator?.url || '')
    }
    contents.on('input-event', (_event, { type }) => {
      if (CLICKS.includes(type)) clicks.set(contents, performance.now())
    })
    contents.setWindowOpenHandler(({ url }) => {
      opens(url)
      return { action: 'deny' }
    })
    contents.on('will-frame-navigate', (event) => {
      if (mayGo(event)) return
      event.preventDefault()
      if (event.isMainFrame) opens(event.url)
    })
    contents.on('will-redirect', (event) => {
      if (mayGo(event)) return
      event.preventDefault()
      if (event.isMainFrame) opens(event.url)
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
    // A website could keep its window from closing.
    contents.on('will-prevent-unload', (event) => event.preventDefault())
    contents.on('context-menu', (_event, { editFlags, isEditable, selectionText, misspelledWord, dictionarySuggestions }) => {
      const spelling: MenuItemConstructorOptions[] = misspelledWord ? [...dictionarySuggestions.map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })), { type: 'separator' }] : []
      if (isEditable) Menu.buildFromTemplate([...spelling, { role: 'cut', enabled: editFlags.canCut }, { role: 'copy', enabled: editFlags.canCopy }, { role: 'paste', enabled: editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' }]).popup()
      else if (selectionText.trim()) Menu.buildFromTemplate([{ role: 'copy' }]).popup()
    })
  })
}

type Permission = Parameters<NonNullable<Parameters<Session['setPermissionRequestHandler']>[0]>>[1]

/** No camera, no notifications, no place: only what's named. */
export function limit(session: Session, allowed: Permission[], downloads: 'ask' | 'never'): void {
  session.setPermissionRequestHandler((_contents, permission, answer) => answer(allowed.includes(permission)))
  session.setPermissionCheckHandler((_contents, permission) => (allowed as string[]).includes(permission))
  session.setDevicePermissionHandler(() => false)
  // Without a place to save to, Electron asks for one. A site can't make it ask by itself.
  session.on('will-download', (event, _item, contents) => {
    if (downloads === 'never' || !contents || !useClick(contents)) event.preventDefault()
  })
}
