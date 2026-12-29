import { Menu, type MenuItemConstructorOptions } from 'electron'

/** The usual menu, so that copy, paste, undo, zoom, close and quit work. `go` shows a screen of Studio's page. */
export function setMenu(go: (screen: '#/' | '#/new' | '#/models' | '#/lessons') => void): void {
  const isMac = process.platform === 'darwin'
  const line: MenuItemConstructorOptions = { type: 'separator' }
  const models: MenuItemConstructorOptions = { label: 'Models and Settings…', accelerator: 'CmdOrCtrl+,', click: () => go('#/models') }
  const step = (label: string, accelerator: string, by: -1 | 1): MenuItemConstructorOptions => ({
    label, accelerator,
    click: (_item, window) => {
      if (window && 'webContents' in window) (window as Electron.BrowserWindow).webContents.navigationHistory.goToOffset(by)
    },
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu', submenu: [{ role: 'about' }, line, models, line, { role: 'services' }, line, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, line, { role: 'quit' }] } satisfies MenuItemConstructorOptions] : []),
    { role: 'fileMenu', submenu: [{ label: 'New App', accelerator: 'CmdOrCtrl+N', click: () => go('#/new') }, line, { role: 'close' }, ...(isMac ? [] : [line, models, line, { role: 'quit' } satisfies MenuItemConstructorOptions])] },
    { role: 'editMenu' },
    {
      role: 'viewMenu',
      submenu: [
        { label: 'Your Apps', accelerator: 'CmdOrCtrl+1', click: () => go('#/') }, { label: 'Lessons', accelerator: 'CmdOrCtrl+2', click: () => go('#/lessons') }, line,
        step('Back', 'CmdOrCtrl+[', -1), step('Forward', 'CmdOrCtrl+]', 1), { role: 'reload' }, line,
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, line, { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    ...(isMac ? [] : [{ role: 'help', submenu: [{ role: 'about' }] } satisfies MenuItemConstructorOptions]),
  ]))
}
