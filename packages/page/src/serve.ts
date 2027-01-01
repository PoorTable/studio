import { ActionError, type Setup, type Studio } from '@studio/project'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { notFound, readBody, Refusal, sendJson } from './answer.ts'
import { eventsFor } from './events.ts'
import { entryPage } from './entry-page.ts'
import { sendEvidence } from './evidence.ts'
import { loadPageFiles } from './files.ts'
import { guardFor } from './guard.ts'
import { refusalPage, STYLE_HASH } from './refusal-page.ts'
import { ActionBody, DefaultsBody, LessonBody, NewAppBody, SetupBody } from './requests.ts'

const HEADERS = {
  'content-security-policy': [
    'default-src \'none\'', 'script-src \'self\'', `style-src 'self' '${STYLE_HASH}'`, 'img-src \'self\'', 'media-src \'self\'', 'font-src \'self\'',
    'connect-src \'self\'', 'frame-src http://localhost:*', 'base-uri \'none\'', 'form-action \'none\'', 'frame-ancestors \'none\'',
    // No script can turn text into elements, whatever an agent wrote in it.
    'require-trusted-types-for \'script\'', 'trusted-types \'none\'',
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'cache-control': 'no-store',
}

export interface PageOptions {
  /** What the page may install, sign in to and test. Without it, the page offers none of that. */
  setup?: Setup
  port?: number
  /** Gets the next address each time one was used, for a user whose browser lost its way in. */
  onNewAddress?(url: string): void
  /** Where Studio writes what went wrong, for a sentence that ends in "says more". */
  detailsIn?: string
}

export interface ServedPage {
  /** Always the newest address. Each works once. */
  readonly url: string
  close(): Promise<void>
}

/** Serves Studio's page to one browser on this computer. Closing it leaves `studio` running. */
export async function servePage(studio: Studio, options: PageOptions = {}): Promise<ServedPage> {
  const files = await loadPageFiles()
  const server = createServer()
  await listen(server, options.port ?? 0)
  const { port } = server.address() as AddressInfo
  const guard = guardFor(port, options.onNewAddress)
  const events = eventsFor(studio, port)

  /** What each address does. An address is a list of its parts. */
  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // As it was sent. `URL` would tidy up tricks such as `..` before anyone sees them.
    const [path, query] = request.url!.split('?')
    const [area, name, ...rest] = partsOf(path!)
    const method = request.method!
    const done = () => void response.writeHead(204).end()

    if (method === 'GET') {
      const file = files.get(path!)
      if (file) return void response.writeHead(200, { 'content-type': file.type }).end(file.body)
      if (area === 'evidence' && rest.length === 2) return sendEvidence(request, response, existing(name!), rest[0]!, rest[1]!)
      if (area === 'api' && rest.length === 0) {
        if (name === 'events') return events.follow(response, new URLSearchParams(query).get('app'))
        if (name === 'models') return sendJson(response, 200, await studio.models())
        if (name === 'setup' && options.setup) return sendJson(response, 200, await options.setup.state())
        if (name === 'lessons') return sendJson(response, 200, studio.lessons())
      }
      throw notFound()
    }
    if (area !== 'api') throw notFound()
    if (method === 'POST' && name === 'apps' && rest.length === 0) {
      const { idea, settings } = await readBody(request, NewAppBody)
      return sendJson(response, 201, { id: await studio.create(idea, settings) })
    }
    if (method === 'POST' && name === 'apps' && rest.length === 2 && rest[1] === 'act') {
      const { id } = existing(rest[0]!)
      await studio.act(id, await readBody(request, ActionBody))
      return done()
    }
    if (method === 'POST' && name === 'setup' && rest.length === 0 && options.setup) {
      await options.setup.act(await readBody(request, SetupBody))
      return done()
    }
    if (method === 'PUT' && name === 'defaults' && rest.length === 0) {
      await studio.setDefaults(await readBody(request, DefaultsBody))
      events.refresh()
      return done()
    }
    if (method === 'PUT' && name === 'lessons' && rest.length === 1) {
      studio.editLesson(rest[0]!, await readBody(request, LessonBody))
      return done()
    }
    if (method === 'DELETE' && name === 'lessons' && rest.length === 1) {
      studio.removeLesson(rest[0]!)
      return done()
    }
    throw notFound()
  }

  function existing(id: string) {
    const app = studio.app(id)
    if (!app) throw new Refusal(404, 'This app isn\'t here any more.')
    return app
  }

  server.on('request', async (request, response) => {
    for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value)
    try {
      const verdict = guard.check(request)
      if ('refused' in verdict) throw new Refusal(403, verdict.refused)
      if ('home' in verdict) return void response.writeHead(303, { location: '/' }).end()
      response.setHeader('set-cookie', verdict.cookie)
      if (verdict.secret === null) await handle(request, response)
      else response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(entryPage(verdict.secret))
    } catch (error) {
      refuse(request, response, error, options.detailsIn)
    }
  })

  return {
    get url() { return guard.url() },
    async close() {
      const closed = once(server, 'close')
      server.close()
      events.close()
      server.closeAllConnections()
      await closed
    },
  }
}

async function listen(server: ReturnType<typeof createServer>, port: number): Promise<void> {
  try {
    await once(server.listen(port, '127.0.0.1'), 'listening')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new Error(`Port ${port} is in use by another program. Choose another one.`, { cause: error })
    throw error
  }
}

function partsOf(path: string): string[] {
  if (!path.startsWith('/')) throw notFound()
  try {
    return path.split('/').slice(1).map(decodeURIComponent)
  } catch {
    throw new Refusal(400, 'There\'s nothing at this address.')
  }
}

function refuse(request: IncomingMessage, response: ServerResponse, error: unknown, detailsIn = 'Its terminal'): void {
  if (response.headersSent) return void response.destroy()
  const known = error instanceof Refusal ? error : error instanceof ActionError ? new Refusal(409, error.message) : null
  // The message can hold text from an agent, which mustn't move the cursor or recolor the terminal.
  if (!known) console.error(`Studio's page ran into a problem: ${String((error as Error)?.stack ?? error).replace(/[^\P{Cc}\n]/gu, ' ')}`)
  const { status, message } = known ?? new Refusal(500, `Something went wrong in Studio. ${detailsIn} says more.`)
  // The rest of a body that's too large isn't worth reading.
  if (!request.complete) response.setHeader('connection', 'close')
  if (request.headers.accept?.includes('text/html')) response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(refusalPage(message))
  else sendJson(response, status, { error: message })
}
