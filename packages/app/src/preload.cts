// All that the page gets from the app: `window.studioApp`. Every call is checked in the app's own process.
// Runs in Chromium's sandbox, where only this older way to load Electron works.
const { contextBridge, ipcRenderer, webFrame } = require('electron') as typeof import('electron')

type Call = (typeof import('./calls.ts').CALLS)[number]
const call = (name: Call) => (...given: string[]): Promise<any> => ipcRenderer.invoke(name, ...given)
contextBridge.exposeInMainWorld('studioApp', {
  showFolder: call('show-folder'), openReport: call('open-report'),
  // A key goes only this way, straight to the app. Nothing here can read one.
  saveKey: call('save-key'), removeKey: call('remove-key'),
})

// The page goes up to the window's upper edge on a Mac, so its buttons get a place, and one can move the window by the page's empty parts.
if (process.platform === 'darwin') webFrame.insertCSS(`
.strip { border-top: 34px solid var(--strip); }
.strip, .top, .lost { -webkit-app-region: drag; }
.strip a, .top a, .lost a { -webkit-app-region: no-drag; }
.home { position: relative; }
.home::before { content: ""; position: absolute; inset: 0 0 auto; height: 40px; -webkit-app-region: drag; }
@media (max-width: 929.98px) { .strip { position: sticky; top: 0; align-self: flex-start; height: 100dvh; overflow: hidden auto; } }`)
