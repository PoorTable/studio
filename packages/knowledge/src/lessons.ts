import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { CHECKS, FormatError, parseAs, type Lesson } from '@studio/project'
import { parseDocument, stringify } from 'yaml'
import { z } from 'zod'
import { kind, readPlain, writeWhole } from './safe-files.ts'
import { clean, oneLine } from './text.ts'

export type Switches = { localOnly: boolean; shareLessons: boolean }

/** A lesson as its file holds it. `switches` are the last known ones of its app. */
export type StoredLesson = Omit<Lesson, 'given' | 'passed'> & { switches: Switches | null }

/** `app: everyone`, for a lesson that isn't one app's. No app can have this id. */
export const EVERYONE = 'everyone'

const APP = `say which app it came from in an \`app:\` line, or write \`app: ${EVERYONE}\``

// Strict, so that a mistyped `app:` or switch can't silently change who gets a lesson.
const Head = z.strictObject({
  title: z.string(),
  app: z.string({ error: APP }).trim().min(1, APP),
  localOnly: z.boolean().optional(),
  shareLessons: z.boolean().optional(),
  job: z.enum(['questions', 'brief', 'look', 'plan', 'tests', 'build', 'lesson', 'dispute']).default('build'),
  check: z.enum(CHECKS).nullable().default(null),
  model: z.string().nullable().default(null),
  libraries: z.record(z.string(), z.number().int().nonnegative()).default({}),
  at: z.string().optional(),
})

const PARTS = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/

/** An id is the name of a file in the lessons folder, and can't be anything else. */
const isId = (id: string): boolean => /^[^./\\\0][^/\\\0]{0,200}$/.test(id) && oneLine(id) === id

export function newId(title: string, at: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '')
  return [at.slice(0, 10), slug, randomBytes(3).toString('hex')].filter(Boolean).join('-')
}

type Read = { sign: string } & ({ lesson: StoredLesson } | { why: string })

/** `lessons/<id>.md`. The files are the truth: each is read again as soon as it changes. */
export function lessonFiles(folder: string) {
  const lessons = join(folder, 'lessons')
  const file = (id: string) => join(lessons, `${id}.md`)
  let known = new Map<string, Read>()
  let version = 0

  /** Throws when the lessons folder is a link or something else than a folder. */
  function usable(): boolean {
    const found = kind(lessons)
    if (found === undefined || found === 'folder') return found === 'folder'
    throw new Error(`${lessons} has to be a folder, not a ${found === 'link' ? 'link' : 'file'}.`)
  }

  function parts(id: string): { head: string; body: string; changed: Date } {
    const { text, changed } = readPlain(file(id))
    const found = PARTS.exec(text)
    if (!found) throw new Error('It has to start with a head between two lines of ---.')
    return { head: found[1]!, body: found[2]!, changed }
  }

  function read(id: string): StoredLesson {
    if (!isId(id)) throw new Error('This name can\'t be an id.')
    const { head, body, changed } = parts(id)
    const { app, localOnly, shareLessons, title, at, ...rest } = parseAs(Head, head)
    const switches = localOnly === undefined || shareLessons === undefined ? null : { localOnly, shareLessons }
    return { ...rest, id, app: app === EVERYONE ? null : app, switches, title: oneLine(title), text: clean(body), at: at ?? changed.toISOString() }
  }

  /** The file as last read, unless its size or one of its times differ. */
  function current(id: string): Read {
    const stats = lstatSync(file(id), { throwIfNoEntry: false })
    const sign = stats ? `${stats.size} ${stats.mtimeMs} ${stats.ctimeMs} ${stats.ino}` : ''
    const before = known.get(id)
    if (before && before.sign === sign) return before
    version += 1
    try {
      return { sign, lesson: read(id) }
    } catch (error) {
      return { sign, why: oneLine(error instanceof FormatError ? error.problems[0]! : (error as Error).message).slice(0, 200) }
    }
  }

  return {
    /** `version` changes whenever a file was added, changed or removed. */
    all(): { lessons: StoredLesson[]; unreadable: string[]; version: number } {
      const next = new Map<string, Read>()
      if (usable()) {
        for (const name of readdirSync(lessons).sort()) {
          if (!name.startsWith('.') && name.endsWith('.md')) next.set(name.slice(0, -3), current(name.slice(0, -3)))
        }
      }
      if (next.size !== known.size) version += 1
      known = next
      const found: StoredLesson[] = []
      const unreadable: string[] = []
      for (const [id, each] of known) {
        if ('lesson' in each) found.push(each.lesson)
        else unreadable.push(`${file(id)} (${each.why})`)
      }
      return { lessons: found, unreadable, version }
    },
    /** Undefined when there's no such lesson that can be read. */
    one(id: string): StoredLesson | undefined {
      try {
        return isId(id) && usable() ? read(id) : undefined
      } catch {
        return undefined
      }
    },
    write({ id, title, text, app, switches, job, check, model, libraries, at }: StoredLesson): void {
      if (!usable()) mkdirSync(lessons, { recursive: true })
      const head = stringify({ title, app: app ?? EVERYONE, ...switches, job, check, model, libraries, at }, { lineWidth: 0 })
      writeWhole(file(id), `---\n${head}---\n${text}\n`)
    },
    /** Writes new switches into the head and leaves the rest of the file as someone wrote it. */
    record({ id, at }: StoredLesson, switches: Switches): void {
      const { head, body } = parts(id)
      const document = parseDocument(head, { uniqueKeys: false })
      document.set('localOnly', switches.localOnly)
      document.set('shareLessons', switches.shareLessons)
      if (!document.has('at')) document.set('at', at)
      writeWhole(file(id), `---\n${document.toString({ lineWidth: 0 })}---\n${body}`)
    },
    remove(id: string): void {
      if (isId(id) && usable() && kind(file(id)) === 'file') rmSync(file(id))
    },
  }
}
