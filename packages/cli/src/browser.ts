import { spawn } from 'node:child_process'

/** Opens the user's browser. False when that can't work, for example without a screen. */
export function openInBrowser(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    // Apart from this terminal, so that Ctrl+C here doesn't also close a browser that this started.
    const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true })
    const opened = (is: boolean) => {
      clearTimeout(timer)
      child.unref()
      resolve(is)
    }
    // Some only end together with the browser.
    const timer = setTimeout(opened, 3000, true)
    child.once('error', () => opened(false))
    child.once('exit', (code) => opened(code === 0))
  })
}
