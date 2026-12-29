import type { IncomingMessage, ServerResponse } from 'node:http'
import type { z } from 'zod'

/** The longest brief fits in a fraction of this. */
const LARGEST_BODY = 1_000_000

/** Something the page is told instead of what it asked for. The message is for the user. */
export class Refusal extends Error {
  override readonly name = 'Refusal'
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const notFound = () => new Refusal(404, 'There\'s nothing at this address.')

export function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(value))
}

/** Reads what the page sent, and checks its size and form. */
export async function readBody<T extends z.ZodType>(request: IncomingMessage, schema: T): Promise<z.infer<T>> {
  if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw new Refusal(415, 'Studio only reads JSON.')
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length
    if (size > LARGEST_BODY) throw new Refusal(413, 'That\'s too long. Try a shorter text.')
    parts.push(part)
  }
  let value: unknown
  try {
    value = JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch {
    throw new Refusal(400, 'That isn\'t valid JSON.')
  }
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const [issue] = result.error.issues
  throw new Refusal(422, `Studio can't use this${issue!.path.length > 0 ? ` (${issue!.path.join('.')})` : ''}: ${issue!.message}`)
}
