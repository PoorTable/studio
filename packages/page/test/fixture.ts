import type { Action, AppState, Settings, Studio } from '@studio/project'
import { request, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http'
import { servePage } from '../src/index.ts'

interface Cleanup { after(work: () => Promise<void> | void): void }

const claude = { model: 'claude', localModel: null, passEnv: ['ANTHROPIC_API_KEY'] }
export const settings: Settings = {
  models: { questions: [claude], design: [claude], planning: [claude], tests: [claude], building: [claude] },
  localOnly: false,
  shareLessons: true,
  limits: { costUsd: 20, minutes: 360, attempts: 3 },
}

export function appState(changes: Partial<AppState> = {}): AppState {
  return {
    id: 'twosome', name: 'Twosome', step: 'building', running: true, needsYou: false,
    idea: 'A habit tracker for couples', folder: '/nowhere', settings, sentTo: ['Anthropic'], waiting: null, doing: null,
    conversation: [], brief: null, look: null, tasks: [], preview: null, costUsd: null, minutes: 0,
    ...changes,
  }
}

/** A Studio that only remembers what it was told. */
export function fakeStudio(apps: AppState[] = [appState()]) {
  const calls: unknown[][] = []
  const listeners = new Set<(id: string) => void>()
  const studio: Studio = {
    apps: () => apps,
    app: (id) => apps.find((app) => app.id === id),
    models: async () => [{ id: 'claude', label: 'Claude', company: 'Anthropic', problem: null, suggestedEnv: 'ANTHROPIC_API_KEY', suits: null }],
    defaults: () => settings,
    setDefaults: async (...given) => void calls.push(['setDefaults', ...given]),
    create: async (...given) => {
      calls.push(['create', ...given])
      return 'new-app'
    },
    act: async (id: string, action: Action) => void calls.push(['act', id, action]),
    lessons: () => ({ lessons: [], problem: 'The search index is damaged.' }),
    editLesson: (...given) => void calls.push(['editLesson', ...given]),
    removeLesson: (...given) => void calls.push(['removeLesson', ...given]),
    onChange: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close: async () => void calls.push(['close']),
  }
  return { studio, apps, calls, listeners, changed: (id: string) => listeners.forEach((listener) => listener(id)) }
}

export interface Answer { status: number; headers: IncomingMessage['headers']; text: string }

/** Plain HTTP, because `fetch` tidies up exactly the paths and headers that these tests are about. */
export function send(port: number, method: string, path: string, headers: OutgoingHttpHeaders = {}, body?: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const sent = request({ host: '127.0.0.1', port, method, path, headers, agent: false }, async (response) => {
      let text = ''
      response.setEncoding('latin1')
      for await (const part of response) text += part
      resolve({ status: response.statusCode!, headers: response.headers, text })
    })
    sent.on('error', reject)
    sent.end(body)
  })
}

/** Serves the page for one test. `get` and `put` come from a browser that opened it properly. */
export async function openPage(t: Cleanup, fake = fakeStudio()) {
  const page = await servePage(fake.studio)
  t.after(() => page.close())
  const address = new URL(page.url)
  const port = Number(address.port)
  const opened = await send(port, 'GET', address.pathname + address.search)
  const cookie = opened.headers['set-cookie']![0]!.split(';')[0]!
  const origin = address.origin
  return {
    ...fake, page, port, address, opened, cookie, origin,
    get: (path: string, headers: OutgoingHttpHeaders = {}) => send(port, 'GET', path, { cookie, ...headers }),
    put: (method: string, path: string, body?: unknown, headers: OutgoingHttpHeaders = {}) =>
      send(port, method, path, { cookie, origin, 'content-type': 'application/json', ...headers }, body === undefined ? undefined : JSON.stringify(body)),
  }
}
