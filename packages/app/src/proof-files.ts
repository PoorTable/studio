import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'
import { isAppId } from './addresses.ts'
import type { AppPlace } from './channel.ts'

export const PROOF_SCHEME = 'studio-report'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm', '.mp4': 'video/mp4',
}

const HEADERS = {
  // Agents work in this folder, so a page in it counts as theirs, whoever wrote it.
  'content-security-policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
}

export const proofAddress = (app: string, file: string[]) => `${PROOF_SCHEME}://app/${[app, ...file].map(encodeURIComponent).join('/')}`

/** Answers with a file of an app's reports, `studio/evidence` in its project, and with no other file. */
export async function answerProof(request: Request, apps: () => Promise<AppPlace[]>): Promise<Response> {
  const file = request.method === 'GET' ? await proofFile(new URL(request.url), await apps()) : null
  if (!file) return new Response('This isn\'t here. Studio writes the report once everything is built.', { status: 404, headers: { ...HEADERS, 'content-type': 'text/plain; charset=utf-8' } })
  const { body, type } = file
  const headers = { ...HEADERS, 'content-type': type, 'accept-ranges': 'bytes' }
  const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '') ?? []
  if (first === undefined) return new Response(body, { headers })
  const [start, end] = [Number(first), last ? Math.min(Number(last), body.length - 1) : body.length - 1]
  if (start > end) return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${body.length}` } })
  return new Response(body.subarray(start, end + 1), { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${body.length}` } })
}

async function proofFile({ host, pathname }: URL, apps: AppPlace[]): Promise<{ body: Buffer<ArrayBuffer>; type: string } | null> {
  try {
    const [id, ...parts] = pathname.split('/').slice(1).map(decodeURIComponent)
    const app = host === 'app' && isAppId(id) ? apps.find((each) => each.id === id) : undefined
    const type = TYPES[extname(parts.at(-1) ?? '').toLowerCase()]
    if (!app || !type || parts.some((part) => part === '' || part.startsWith('.') || /[/\\\0]/.test(part))) return null
    // A folder or a file could still be a link to somewhere else.
    const folder = join(await realpath(app.folder), 'studio', 'evidence')
    const path = join(folder, ...parts)
    if (!path.startsWith(folder + sep) || await realpath(path) !== path) return null
    await using file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    return (await file.stat()).isFile() ? { body: await file.readFile(), type } : null
  } catch {
    return null
  }
}
