import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http'

/** Whether a request may pass: `next` when it may, a `cookie` for the one that opens the page, or why it's refused. */
export type Verdict = { next: true } | { cookie: string } | { home: true } | { refused: string }

const secret = () => randomBytes(32).toString('base64url')
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())

/** Lets in only the browser that opened the one-time address, and only from the page itself. */
export function guardFor(port: number): { url: string; check(request: IncomingMessage): Verdict } {
  const host = `127.0.0.1:${port}`
  const origin = `http://${host}`
  const key = secret()
  const session = secret()
  // Cookies are shared between ports, so a second Studio needs a name of its own.
  const name = `studio-${port}`
  let used = false

  return {
    url: `${origin}/?key=${key}`,
    check({ headers, method, url = '' }) {
      // A website can point its own name at this computer, but it can't change the name the browser sends.
      if (headers.host !== host) return { refused: 'Studio only answers at the address it opened itself.' }
      const reads = method === 'GET'
      if (headers.origin === undefined ? !reads : headers.origin !== origin) return { refused: 'Studio doesn\'t answer other websites.' }

      const known = same(cookie(headers, name), session)
      const given = reads && url.startsWith('/?key=') ? url.slice('/?key='.length) : null
      if (given === null) return known ? { next: true } : { refused: 'This page is open only to the browser that Studio opened it in.' }
      if (known) return { home: true }
      if (used || !same(given, key)) return { refused: 'This address works only once, and it was used already.' }
      used = true
      // It lasts longer than the browser window, so closing that doesn't lock the user out. It ends with Studio.
      return { cookie: `${name}=${session}; Path=/; Max-Age=604800; HttpOnly; SameSite=Strict` }
    },
  }
}

function cookie(headers: IncomingHttpHeaders, name: string): string {
  const found = headers.cookie?.split(';').map((each) => each.trim()).find((each) => each.startsWith(`${name}=`))
  return found?.slice(name.length + 1) ?? ''
}
