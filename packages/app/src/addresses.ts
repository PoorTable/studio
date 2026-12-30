// Which address may be shown where. Whatever isn't named here goes nowhere.

/** What to do with an address that something wants to open. */
export type Opening =
  | { open: 'site'; port: number }
  /** A screenshot, a recording or a page of an app's reports. */
  | { open: 'proof'; app: string; file: string[] }
  /** Opens outside Studio, so only after a click. */
  | { open: 'browser'; url: string }

/** As the engine makes them from an app's name. */
export const isAppId = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(value)

/** Whether Studio's window may go there by itself. Screens differ only in what comes after the `#`. */
export function staysInPage(address: string, page: string): boolean {
  const url = URL.parse(address)
  return url?.origin === page && url.pathname === '/'
}

/**
 * The frames in Studio's page show the preview and the looks. The page chooses which. A site in a frame may
 * only go on within itself, because other addresses of this computer can belong to anything.
 */
export function mayFrame(address: string, from: string | null): boolean {
  if (['about:blank', 'about:srcdoc'].includes(address)) return true
  const port = sitePort(address)
  return port !== null && (from === null || port === sitePort(from))
}

/** What a link in Studio's page opens. */
export function fromPage(address: string, page: string): Opening | null {
  const url = URL.parse(address)
  if (!url) return null
  if (url.origin === page) return proofAt(url)
  const port = sitePort(address)
  return port === null ? elsewhere(url) : { open: 'site', port }
}

/** What a link in a generated website opens. */
export function fromSite(address: string, site: string): Opening | { open: 'here'; url: string } | null {
  const url = URL.parse(address)
  if (!url) return null
  if (url.origin === site) return { open: 'here', url: url.href }
  // Without the rest, which could attach files or write to more people than the link shows.
  if (url.protocol === 'mailto:') return { open: 'browser', url: `mailto:${url.pathname}` }
  return elsewhere(url)
}

/** Generated websites always come under the name `localhost`, Studio's page never does. */
function sitePort(address: string): number | null {
  const url = URL.parse(address)
  return url && url.protocol === 'http:' && url.hostname === 'localhost' && url.port !== '' ? Number(url.port) : null
}

function proofAt({ pathname }: URL): Opening | null {
  let parts: string[]
  try {
    parts = pathname.split('/').slice(1).map(decodeURIComponent)
  } catch {
    return null
  }
  const [area, app, ...file] = parts
  return area === 'evidence' && isAppId(app) && file.length === 2 && !file.some((name) => /[/\\\0]/.test(name)) ? { open: 'proof', app, file } : null
}

/** Another website. Never a program on this computer, where a link could do something as the user. */
function elsewhere(url: URL): Opening | null {
  const { protocol, hostname, username, password, href } = url
  const isHere = /^(localhost|.*\.localhost)\.?$/.test(hostname) || /^(127\.|0\.)/.test(hostname) || hostname.startsWith('[')
  return ['http:', 'https:'].includes(protocol) && !isHere && !username && !password ? { open: 'browser', url: href } : null
}
