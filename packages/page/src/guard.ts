import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http'

/** Whether a request may pass. `secret` is for the first visit only, `home` for an old address in the browser that already is in. */
export type Verdict = { cookie: string; secret: string | null } | { home: true } | { refused: string }

const random = () => randomBytes(32).toString('base64url')
const same = (a: unknown, b: string) => timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(b).digest())
const FOREIGN = 'Studio doesn\'t answer other websites.'

/**
 * Lets in only the page itself, in a browser that opened the one-time address.
 *
 * The cookie alone isn't enough: browsers send it to every port of this computer, so any program here could collect it.
 * The page keeps a secret besides, which its browser gives to no other address, and sends it with all it reads and does.
 */
export function guardFor(port: number, onNewAddress?: (url: string) => void): { url(): string; check(request: IncomingMessage): Verdict } {
  const host = `127.0.0.1:${port}`
  const origin = `http://${host}`
  const session = random()
  const secret = random()
  const name = `studio-${port}`
  // It ends with Studio, however long the browser keeps it.
  const cookie = `${name}=${session}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict`
  let key = random()
  const url = () => `${origin}/?key=${key}`

  return {
    url,
    check({ headers, method, url: path = '' }) {
      // A website can point its own name at this computer, but it can't change the name the browser sends.
      if (headers.host !== host) return { refused: 'Studio only answers at the address it opened itself.' }
      const reads = method === 'GET'
      if (headers.origin === undefined ? !reads : headers.origin !== origin) return { refused: FOREIGN }

      const known = same(cookieIn(headers, name), session)
      if (reads && path.startsWith('/?key=')) {
        if (same(path.slice('/?key='.length), key)) {
          // The next one, for a user whose browser loses the cookie or the secret.
          key = random()
          onNewAddress?.(url())
          return { cookie, secret }
        }
        return known ? { home: true } : { refused: 'This address works only once, and it was used already.' }
      }

      // Older browsers don't say where a request comes from. The page's files are no secret, and the rest needs one.
      const from = headers['sec-fetch-site']
      if (from !== undefined && from !== 'same-origin' && !(from === 'none' && path === '/')) return { refused: FOREIGN }
      if (!known) return { refused: 'This page is open only to the browser that Studio opened it in.' }
      if (path.startsWith('/evidence/') && from !== 'same-origin') return { refused: FOREIGN }
      if (path.startsWith('/api/') && !same(headers['studio-secret'], secret)) return { refused: 'Studio doesn\'t know this page any more. Open the newest address that your terminal shows.' }
      return { cookie, secret: null }
    },
  }
}

function cookieIn(headers: IncomingHttpHeaders, name: string): string {
  const found = headers.cookie?.split(';').map((each) => each.trim()).find((each) => each.startsWith(`${name}=`))
  return found?.slice(name.length + 1) ?? ''
}
