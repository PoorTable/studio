import { randomBytes } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

const LARGEST = 64 * 1024

/** Reads an ordinary file of a sensible size. Never a link, and never waits on a pipe. */
export function readPlain(file: string, largest = LARGEST): { text: string; changed: Date } {
  const handle = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stats = fstatSync(handle)
    if (!stats.isFile()) throw new Error('This isn\'t a file.')
    if (stats.size > largest) throw new Error('This file is too large.')
    return { text: readFileSync(handle, 'utf8'), changed: stats.mtime }
  } finally {
    closeSync(handle)
  }
}

/** Writes beside the file and moves it into place, so nobody reads half of it and a link is replaced, not followed. */
export function writeWhole(file: string, text: string): void {
  const draft = `${file}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeFileSync(draft, text, { flag: 'wx' })
    renameSync(draft, file)
  } finally {
    rmSync(draft, { force: true })
  }
}

/** Undefined when nothing is there. A link counts as itself. */
export function kind(path: string): 'file' | 'folder' | 'link' | 'other' | undefined {
  const stats = lstatSync(path, { throwIfNoEntry: false })
  if (!stats) return undefined
  return stats.isSymbolicLink() ? 'link' : stats.isDirectory() ? 'folder' : stats.isFile() ? 'file' : 'other'
}
