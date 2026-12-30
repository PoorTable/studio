import { SetupError, studioHome } from '@studio/agents'
import { AlreadyRunning, type Engine } from '@studio/engine'
import { servePage, type PageOptions, type ServedPage } from '@studio/page'
import type { Setup, Studio } from '@studio/project'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { forgetAddress, keepAddress, runningAddress } from './address.ts'
import { openInBrowser } from './browser.ts'
import { untilInterrupted } from './interrupt.ts'
import { openSetup } from './setup.ts'
import { openRealStudio } from './together.ts'

/** Away from the ports of previews and of agents. Always the same, because the browser keeps drafts for each port. */
export const USUAL_PORTS = Array.from({ length: 10 }, (_, index) => 4280 + index)

interface OpenOptions {
  /** Undefined for the usual one. */
  port?: number
  browser: boolean
}

/** Runs Studio until Ctrl+C, or leads to the one that is running. */
export async function open(options: OpenOptions): Promise<number> {
  const [home, projects] = [resolve(studioHome()), resolve(process.env.STUDIO_APPS || join(homedir(), 'Studio'))]
  const run = async (signal: AbortSignal) => {
    let studio: Engine
    try {
      studio = await openRealStudio(home, projects)
    } catch (error) {
      if (error instanceof AlreadyRunning) return leadToRunning(home, options.browser)
      // A folder that can't be used, or a damaged file. Anything else is a mistake in Studio.
      if ((error as Error).constructor === Error) throw new SetupError((error as Error).message)
      throw error
    }
    let page: ServedPage | undefined
    const setup = openSetup()
    try {
      page = await show(studio, setup, home, projects, options, signal)
      if (!signal.aborted) await new Promise((stop) => signal.addEventListener('abort', stop, { once: true }))
    } finally {
      forgetAddress(home) // First, because another Studio may start as soon as this one lets go of the folder.
      await Promise.all([setup.close(), studio.close()])
      await page?.close()
    }
  }
  // Ctrl+C is the usual way to end it.
  return (await untilInterrupted(run, 'Stopping Studio. This can take a few seconds.')) ?? 0
}

/** Serves the page, leads the user there and says where things lie. */
async function show(studio: Studio, setup: Setup, home: string, projects: string, { port, browser }: OpenOptions, signal: AbortSignal): Promise<ServedPage> {
  const used = Promise.withResolvers<boolean>()
  let isIntroduced = false
  const page = await serveAt(port === undefined ? USUAL_PORTS : [port], studio, (url) => {
    keepAddress(home, url)
    used.resolve(true)
    if (isIntroduced) console.log(LOST(url))
  }, { setup })
  keepAddress(home, page.url)
  const isOpen = browser && await openInBrowser(page.url) && await Promise.race([used.promise, wait(10_000, false, { signal }).catch(() => false)])
  console.log(isOpen ? `Studio is open in your browser.\n${LOST(page.url)}` : OPEN_THIS(page.url))
  console.log(`\nYour apps:          ${projects}\nStudio's own files: ${home}\n\nPress Ctrl+C to stop. Your apps go on from there next time.\n`)
  isIntroduced = true
  return page
}

const LOST = (url: string) => `If your browser loses its way, open this address. It works once:\n  ${url}`
const OPEN_THIS = (url: string) => `Open this address in your browser. It works once:\n  ${url}`

/** Serves the page at the first of these ports that is free. */
export async function serveAt([port, ...others]: number[], studio: Studio, onNewAddress: (url: string) => void, more: Pick<PageOptions, 'setup' | 'detailsIn'> = {}): Promise<ServedPage> {
  try {
    return await servePage(studio, { port, onNewAddress, ...more })
  } catch (error) {
    if (((error as Error).cause as NodeJS.ErrnoException | undefined)?.code !== 'EADDRINUSE') throw error
    if (others.length === 0) throw new SetupError((error as Error).message)
    return serveAt(others, studio, onNewAddress, more)
  }
}

async function leadToRunning(home: string, browser: boolean): Promise<number> {
  const url = await runningAddress(home)
  if (!url) throw new SetupError('Studio is running already, but it is just starting or stopping. Try again in a moment.')
  console.log(`Studio is running already. ${browser && await openInBrowser(url) ? "It's open in your browser." : OPEN_THIS(url)}`)
  return 0
}
