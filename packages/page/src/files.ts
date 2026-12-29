import { readdir, readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface PageFile { type: string; body: Buffer | string }

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ts': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
}

const PACKAGES: Record<string, string> = {
  'preact': '/vendor/preact.js',
  'preact/hooks': '/vendor/preact-hooks.js',
  'htm': '/vendor/htm.js',
  '@studio/project/proof': '/vendor/proof.js',
}

/** Everything the page consists of, by address. It's a fixed list, so no address can lead to another file. */
export async function loadPageFiles(): Promise<Map<string, PageFile>> {
  const files = new Map<string, PageFile>()
  for (const [folder, address] of [['../browser/', '/page/'], ['../fonts/', '/fonts/']] as const) {
    const place = new URL(folder, import.meta.url)
    for (const name of await readdir(place)) {
      const type = TYPES[extname(name)]
      if (!type) continue
      const body = await readFile(new URL(name, place))
      files.set(address + name, { type, body: name.endsWith('.ts') ? withAddresses(withoutTypes(body.toString('utf8'))) : body })
    }
  }
  for (const [name, address] of Object.entries(PACKAGES)) {
    const file = fileURLToPath(import.meta.resolve(name))
    const source = await readFile(file, 'utf8')
    files.set(address, { type: TYPES['.ts']!, body: withAddresses(file.endsWith('.ts') ? withoutTypes(source) : source) })
  }
  files.set('/', files.get('/page/index.html')!)
  return files
}

/** A browser can't look for packages, and a list that tells it where they are would have to be an inline script. */
function withAddresses(source: string): string {
  return source.replace(/(\bfrom\s*|\bimport\s*)(["'])([^"'./][^"']*)\2/g, (whole, before: string, _quote, name: string) => {
    const address = PACKAGES[name]
    return address ? `${before}"${address}"` : whole
  })
}

/** Without the note that Node prints about this function on the user's terminal. */
function withoutTypes(source: string): string {
  const { emitWarning } = process
  process.emitWarning = () => {}
  try {
    return stripTypeScriptTypes(source)
  } finally {
    process.emitWarning = emitWarning
  }
}
