import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

/** Every page with a fixed address. Pages such as /habits/[id] are looked at where the acceptance tests end. */
export const pages = readdirSync('src/app', { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /^page\.tsx?$/.test(entry.name))
  .map((entry) => ({ file: join(entry.parentPath, entry.name), folder: relative('src/app', entry.parentPath) }))
  .filter(({ folder }) => !folder.includes('['))
  // A folder in brackets, such as (shop), isn't part of the address.
  .map(({ file, folder }) => ({ file, path: `/${folder.split('/').filter((part) => !part.startsWith('(')).join('/')}` }))
  .toSorted((a, b) => a.path.localeCompare(b.path))
