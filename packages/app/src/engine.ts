// Studio's engine, as a process of its own. The window starts it with the app's own Node and is told
// the page's address over the channel between them. When that channel closes, the engine stops by itself.
import { plainText, SetupError, studioHome } from '@studio/agents'
import { checkBoundary } from '@studio/boundary'
import { openRealStudio, openSetup, serveAt, untilInterrupted, USUAL_PORTS } from '@studio/cli'
import { AlreadyRunning, type Engine } from '@studio/engine'
import type { ServedPage } from '@studio/page'
import type { Studio } from '@studio/project'
import { homedir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { AppPlace, SavedKeys, ToEngine, ToWindow } from './channel.ts'
import { pathOfShell, searchPath } from './search-path.ts'

const tell = (message: ToWindow) => void (process.connected && process.send!(message, () => {}))
const stopped = new AbortController()
let studio: Engine | undefined
let saved: SavedKeys = {}
const keysCame = Promise.withResolvers<void>()
stopped.signal.addEventListener('abort', () => keysCame.resolve())
process.on('disconnect', () => stopped.abort())
process.on('message', (message: ToEngine) => {
  if (message.do === 'stop') stopped.abort()
  else if (message.do === 'use-keys') {
    saved = message.keys
    keysCame.resolve()
    tell({ is: 'keys-used', ask: message.ask })
  } else tell({ is: 'apps', ask: message.ask, apps: studio ? placesOf(studio) : [] })
})

try {
  await untilInterrupted((interrupted) => run(AbortSignal.any([interrupted, stopped.signal])), 'Stopping Studio.')
} catch (error) {
  const isForUser = error instanceof SetupError || error instanceof AlreadyRunning
  tell({ is: 'problem', text: isForUser ? plainText(error.message) : 'Studio ran into a problem that it doesn\'t know.' })
  // It can quote something that an agent wrote.
  if (!isForUser) console.error(plainText((error as Error)?.stack ?? String(error)))
  process.exitCode = 1
}
// Nothing else may keep it alive.
if (process.connected) process.disconnect()

async function run(signal: AbortSignal): Promise<void> {
  const shell = process.env.SHELL || userInfo().shell
  process.env.PATH = searchPath({
    first: [dirname(process.execPath)], shell: shell ? await pathOfShell(shell, process.env) : null,
    own: process.env.PATH, home: homedir(), platform: process.platform,
  })
  const { problems, warnings } = await checkBoundary()
  for (const warning of warnings) console.error(warning)
  if (problems.length > 0) throw new SetupError(problems.join('\n'))
  await keysCame.promise // The apps go on at once, and need them.
  if (signal.aborted) return

  const keys = { of: (model: string) => (Object.hasOwn(saved, model) ? saved[model]! : null) }
  const home = resolve(studioHome())
  try {
    studio = await openRealStudio(home, resolve(process.env.STUDIO_APPS || join(homedir(), 'Studio')), keys)
  } catch (error) {
    if (error instanceof AlreadyRunning) throw new SetupError('Studio is running already, probably in a terminal. Stop it there, then try again.')
    // A folder that can't be used, or a damaged file. Anything else is a mistake in Studio.
    if ((error as Error).constructor === Error) throw new SetupError((error as Error).message)
    throw error
  }
  const setup = openSetup(keys)
  let page: ServedPage | undefined
  try {
    page = await serveAt(USUAL_PORTS, studio, (url) => tell({ is: 'address', url }), { setup, detailsIn: `Its log in ${join(home, 'app.log')}` })
    tell({ is: 'address', url: page.url })
    if (!signal.aborted) await new Promise((stop) => signal.addEventListener('abort', stop, { once: true }))
  } finally {
    await Promise.all([setup.close(), studio.close()])
    await page?.close()
  }
}

function placesOf(studio: Studio): AppPlace[] {
  return studio.apps().flatMap(({ id }) => {
    const app = studio.app(id)
    return app ? [{ id, name: app.name, folder: app.folder, site: Number(URL.parse(app.preview ?? '')?.port) || null }] : []
  })
}
