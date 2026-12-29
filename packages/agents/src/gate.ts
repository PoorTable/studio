import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { json } from 'node:stream/consumers'
import { isSameModel, MODEL_SERVERS, type ModelServer } from './model-servers.ts'

export interface Gate {
  port: number
  url: string
  close(): Promise<void>
}

const BODY_LIMIT = 64 * 1024 * 1024

/**
 * Stands between a job and a model server. The server itself isn't confined, and it also downloads
 * models from any address and uploads, replaces and deletes them. A job that reached all of that
 * could send the project's text anywhere. So only chats with the job's own model get through.
 */
export async function openGate(server: ModelServer, onRefused: (what: string) => void): Promise<Gate> {
  const { label, list, nameField, aboutModel } = MODEL_SERVERS[server.kind]
  const gate = createServer((incoming, answer) => {
    answer.on('error', () => {}) // The job left.
    handle(incoming, answer).catch(() => reply(answer, 502, `${label} doesn't answer.`))
  })

  async function handle(incoming: IncomingMessage, answer: ServerResponse): Promise<void> {
    const what = `${incoming.method} ${incoming.url}`
    if (what === list) {
      const upstream = await ask(server.port, incoming, '')
      const { models } = await json(upstream) as { models: Record<string, unknown>[] }
      // With `:latest`, so an agent can say that the full name was needed.
      const own = models.filter((entry) => isSameModel(entry[nameField], server.model))
      answer.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ models: own }))
      return
    }
    const sent = aboutModel.includes(what) ? await wholeBody(incoming) : null
    const body = sent === null ? null : checked(sent, server.model)
    if (body === null) {
      onRefused(`${label}: ${what.slice(0, 200)}`)
      reply(answer, 403, "Studio doesn't let jobs do this.")
      return
    }
    const upstream = await ask(server.port, incoming, body, answer)
    answer.writeHead(upstream.statusCode ?? 502, { 'content-type': upstream.headers['content-type'] ?? 'application/json' })
    upstream.on('error', () => answer.destroy()).pipe(answer)
  }

  await new Promise<void>((resolve, reject) => gate.once('error', reject).listen(0, '127.0.0.1', resolve))
  const { port } = gate.address() as AddressInfo
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => {
      gate.close(() => resolve())
      gate.closeAllConnections()
    }),
  }
}

/** What the job sent, or null once it's more than any chat needs. */
async function wholeBody(incoming: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of incoming.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += part.length
    if (size > BODY_LIMIT) return null
    parts.push(part)
  }
  return Buffer.concat(parts).toString('utf8')
}

/** Sends a request on, without the job's own headers. Ends it when the job no longer waits for the answer. */
function ask(port: number, { method, url }: IncomingMessage, body: string, answer?: ServerResponse): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const outgoing = request({
      host: '127.0.0.1', port, method, path: url,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, resolve)
    outgoing.once('error', reject)
    answer?.once('close', () => outgoing.destroy())
    outgoing.end(body)
  })
}

/**
 * The request in a form that every server reads the same way, or null if it isn't only about `model`.
 * Ollama takes any spelling of a field's name and the last of several, so `{"model":"a","Model":"b"}`
 * would get past a look at `model` alone.
 */
function checked(body: string, model: string): string | null {
  let asked: unknown
  try {
    asked = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof asked !== 'object' || asked === null || Array.isArray(asked)) return null
  const names = Object.keys(asked).filter((name) => name.toLowerCase() === 'model')
  if (names.join() !== 'model' || (asked as { model: unknown }).model !== model) return null
  return hasLinkedPicture((asked as { messages?: unknown }).messages) ? null : JSON.stringify(asked)
}

/** A server would open such a link itself, and the link could carry text out. */
function hasLinkedPicture(messages: unknown): boolean {
  if (!Array.isArray(messages)) return false
  return messages.flatMap((message) => message?.content ?? []).some((part) => {
    if (typeof part !== 'object' || part === null || !('image_url' in part)) return false
    const link = part.image_url?.url ?? part.image_url
    return typeof link !== 'string' || !link.startsWith('data:')
  })
}

function reply(answer: ServerResponse, status: number, message: string): void {
  if (answer.headersSent) return void answer.destroy()
  // Closed, because the rest of a refused request may never end.
  answer.writeHead(status, { 'content-type': 'application/json', connection: 'close' }).end(JSON.stringify({ error: { message } }))
}
