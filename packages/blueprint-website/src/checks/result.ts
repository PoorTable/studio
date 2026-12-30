import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const LARGEST = 20_000_000

/** Where a job leaves its result, see `inside/seal.ts`. `read` returns undefined for anything that wasn't signed with the key. */
export async function openResult(folder: string): Promise<{ folder: string; read(): Promise<unknown> }> {
  const key = randomBytes(32).toString('hex')
  await mkdir(folder, { mode: 0o700 })
  await writeFile(join(folder, 'key'), key, { mode: 0o600 })
  return {
    folder,
    async read() {
      const content = await readBytes(join(folder, 'result'), LARGEST)
      const at = content?.indexOf('\n') ?? -1
      if (!content || at === -1) return undefined
      const text = content.subarray(at + 1)
      const right = createHmac('sha256', key).update(text).digest('hex')
      const found = content.subarray(0, at).toString('latin1')
      return found.length === right.length && timingSafeEqual(Buffer.from(found, 'latin1'), Buffer.from(right)) ? JSON.parse(text.toString('utf8')) as unknown : undefined
    },
  }
}

/** The content of an ordinary file that generated code may have written. Undefined for a link, a pipe or a huge file. */
export async function readBytes(path: string, largest: number): Promise<Buffer | undefined> {
  await using file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null)
  const stats = await file?.stat()
  return file && stats?.isFile() && stats.size <= largest ? await file.readFile() : undefined
}
