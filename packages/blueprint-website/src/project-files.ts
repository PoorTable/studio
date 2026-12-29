import { constants } from 'node:fs'
import { mkdir, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'

const SIZE_LIMIT = 200_000

/**
 * A folder of a project, created when it's missing. Refuses a link, because an agent may have left
 * it there, and it could lead anywhere on this computer.
 */
export async function folderIn(project: string, name: string): Promise<string> {
  const path = join(await realpath(project), name)
  await mkdir(path, { recursive: true })
  if (await realpath(path) !== path) throw new Error(`${name} is a link. It has to be a folder of the project.`)
  return path
}

/** Replaces a file. Fails when a link is in its place. */
export async function writePlain(path: string, text: string): Promise<void> {
  await using file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW)
  await file.writeFile(text)
}

/** The text of an ordinary file. Empty for anything else, such as a link, a folder or a huge file. */
export async function readPlain(path: string, sizeLimit = SIZE_LIMIT): Promise<string> {
  await using file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null)
  const stats = await file?.stat()
  return file && stats?.isFile() && stats.size <= sizeLimit ? await file.readFile('utf8') : ''
}
