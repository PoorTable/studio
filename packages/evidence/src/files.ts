// Everything in a project may be hostile, so no link in it is followed, neither to read nor to write.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const LARGEST_TEXT = 2_000_000

export type Found = 'file' | 'folder' | 'nothing' | 'link' | 'other'

/** What is at `path` below `root`. A link anywhere on the way counts as a link. */
export async function lookAt(root: string, path: string): Promise<{ found: Found; size: number }> {
  let at = root
  let found: Found = 'folder'
  let size = 0
  for (const part of path.split('/')) {
    if (found !== 'folder') return { found: 'nothing', size: 0 }
    at = join(at, part)
    const stats = await lstat(at).catch(() => null)
    if (!stats) return { found: 'nothing', size: 0 }
    found = stats.isSymbolicLink() ? 'link' : stats.isDirectory() ? 'folder' : stats.isFile() ? 'file' : 'other'
    size = stats.size
    if (found === 'link') break
  }
  return { found, size }
}

/** The text of a file in the project, or why it isn't read. */
export async function textOf(project: string, path: string): Promise<{ text: string } | { problem: string }> {
  const { found, size } = await lookAt(project, path)
  if (found === 'nothing') return { problem: `${path} is missing.` }
  if (found === 'link') return { problem: `${path} is a link or lies behind one, so it isn't read.` }
  if (found !== 'file') return { problem: `${path} isn't a file.` }
  if (size > LARGEST_TEXT) return { problem: `${path} is too large to read.` }
  try {
    return { text: await readFile(join(project, path), 'utf8') }
  } catch {
    return { problem: `${path} can't be read.` }
  }
}

/** Makes a folder of the project, and refuses one that would lead somewhere else. */
export async function ownFolder(project: string, path: string): Promise<void> {
  const { found } = await lookAt(project, path)
  if (found === 'link') throw new Error(`${join(project, path)} is a link or lies behind one. Remove the link and try again.`)
  await mkdir(join(project, path), { recursive: true })
}

/** Writes beside the file and renames, which replaces a link instead of writing through it. */
export async function replaceFile(file: string, content: string): Promise<void> {
  const draft = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(draft, content, { flag: 'wx' })
    await rename(draft, file)
  } finally {
    await rm(draft, { force: true })
  }
}
