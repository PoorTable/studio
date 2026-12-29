import type { AppState } from '@studio/project'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { notFound } from './answer.ts'

const TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm', '.mp4': 'video/mp4',
}

/** Sends a screenshot or recording that the evidence of a task lists, and no other file of the project. */
export async function sendEvidence(request: IncomingMessage, response: ServerResponse, app: AppState, taskId: string, file: string): Promise<void> {
  const task = app.tasks.find(({ id }) => id === taskId)
  const listed = task?.evidence?.criteria.flatMap(({ screenshots, recording }) => [...screenshots.map((each) => each.file), recording])
  const type = TYPES[extname(file).toLowerCase()]
  if (!listed?.includes(file) || !type) throw notFound()

  // Agents work on the project, so a listed file could still be a link to somewhere else.
  const folder = join(await realpath(app.folder).catch(() => { throw notFound() }), 'studio', 'evidence', taskId)
  const path = join(folder, file)
  if (!path.startsWith(`${folder}/`) || await realpath(path).catch(() => null) !== path) throw notFound()

  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => { throw notFound() })
  try {
    const stats = await handle.stat()
    if (!stats.isFile()) throw notFound()
    const part = partOf(request.headers.range, stats.size)
    if (part === 'outside') {
      response.writeHead(416, { 'content-range': `bytes */${stats.size}` }).end()
      return
    }
    const [start, end] = part ?? [0, stats.size - 1]
    response.writeHead(part ? 206 : 200, {
      'content-type': type,
      'content-length': end - start + 1,
      'accept-ranges': 'bytes',
      ...(part && { 'content-range': `bytes ${start}-${end}/${stats.size}` }),
    })
    if (stats.size === 0) response.end()
    else await pipeline(handle.createReadStream({ start, end, autoClose: false }), response)
  } finally {
    await handle.close()
  }
}

/** Safari plays a recording only when it can ask for it in parts. */
function partOf(range: string | undefined, size: number): [number, number] | 'outside' | null {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range ?? '') ?? []
  if (first === undefined || (first === '' && last === '')) return null
  const start = first === '' ? Math.max(0, size - Number(last)) : Number(first)
  const end = first === '' || last === '' ? size - 1 : Math.min(Number(last), size - 1)
  return start >= size || start > end ? 'outside' : [start, end]
}
