import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { CHECKS, parseAs, type Lesson } from '@studio/project'
import { stringify } from 'yaml'
import { z } from 'zod'
import { kind, readPlain, writeWhole } from './safe-files.ts'
import { clean, oneLine } from './text.ts'

export type StoredLesson = Omit<Lesson, 'given' | 'passed'>

// Strict, so that a mistyped `app:` can't silently make a lesson everyone's.
const Head = z.strictObject({
  title: z.string(),
  app: z.string().nullable().default(null),
  job: z.enum(['questions', 'brief', 'look', 'plan', 'tests', 'build', 'lesson', 'dispute']).default('build'),
  check: z.enum(CHECKS).nullable().default(null),
  model: z.string().nullable().default(null),
  libraries: z.record(z.string(), z.number().int().nonnegative()).default({}),
  at: z.string().optional(),
})

/** An id is the name of a file in the lessons folder, and can't be anything else. */
const isId = (id: string): boolean => /^[^./\\\0][^/\\\0]{0,200}$/.test(id) && oneLine(id) === id

export function newId(title: string, at: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '')
  return [at.slice(0, 10), slug, randomBytes(3).toString('hex')].filter(Boolean).join('-')
}

/** `lessons/<id>.md`. The files are the truth, so they're read anew each time. */
export function lessonFiles(folder: string) {
  const lessons = join(folder, 'lessons')
  const file = (id: string) => join(lessons, `${id}.md`)

  /** Throws when the lessons folder is a link or something else than a folder. */
  function usable(): boolean {
    const found = kind(lessons)
    if (found === undefined || found === 'folder') return found === 'folder'
    throw new Error(`${lessons} has to be a folder, not a ${found === 'link' ? 'link' : 'file'}.`)
  }

  function read(id: string): StoredLesson {
    const { text, changed } = readPlain(file(id))
    const parts = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(text)
    if (!parts) throw new Error('It has to start with a head between two lines of ---.')
    const head = parseAs(Head, parts[1]!)
    return { ...head, id, title: oneLine(head.title), text: clean(parts[2]!), at: head.at ?? changed.toISOString() }
  }

  return {
    all(): { lessons: StoredLesson[]; unreadable: string[] } {
      const found: StoredLesson[] = []
      const unreadable: string[] = []
      if (usable()) {
        for (const name of readdirSync(lessons).sort()) {
          if (name.startsWith('.') || !name.endsWith('.md')) continue
          const id = name.slice(0, -3)
          try {
            if (!isId(id)) throw new Error('This name can\'t be an id.')
            found.push(read(id))
          } catch {
            unreadable.push(file(id))
          }
        }
      }
      return { lessons: found, unreadable }
    },
    /** Undefined when there's no such lesson that can be read. */
    one(id: string): StoredLesson | undefined {
      try {
        return isId(id) && usable() ? read(id) : undefined
      } catch {
        return undefined
      }
    },
    write({ id, title, text, app, job, check, model, libraries, at }: StoredLesson): void {
      if (!usable()) mkdirSync(lessons, { recursive: true })
      const head = stringify({ title, app, job, check, model, libraries, at }, { lineWidth: 0 })
      writeWhole(file(id), `---\n${head}---\n${text}\n`)
    },
    remove(id: string): void {
      if (isId(id) && usable() && kind(file(id)) === 'file') rmSync(file(id))
    },
  }
}
