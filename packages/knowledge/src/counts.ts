import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { kind, readPlain, writeWhole } from './safe-files.ts'

const Counts = z.record(z.string(), z.strictObject({ given: z.number().int().nonnegative(), passed: z.number().int().nonnegative() }))
export type Counts = z.infer<typeof Counts>

/** `counts.json`, apart from the lessons and from the index, which can be deleted. */
export function countsFile(folder: string) {
  const file = join(folder, 'counts.json')
  const read = (): Counts => (kind(file) === undefined ? {} : Counts.parse(JSON.parse(readPlain(file, 8 * 1024 * 1024).text)))
  return {
    /** Empty when the file is damaged. `damaged` then says so. */
    read(): { counts: Counts; damaged: string | null } {
      try {
        return { counts: read(), damaged: null }
      } catch {
        return { counts: {}, damaged: `${file} is damaged, so lessons aren't counted. Delete it to start counting again.` }
      }
    },
    /** Leaves a damaged file as it is. */
    change(change: (counts: Counts) => void): void {
      const counts = read()
      change(counts)
      mkdirSync(folder, { recursive: true })
      writeWhole(file, `${JSON.stringify(counts)}\n`)
    },
  }
}
