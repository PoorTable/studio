import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Guide, Knowledge, Lesson, LessonSwitches, Search } from '@studio/project'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { openKnowledge } from '../src/index.ts'

export const open = { localOnly: false, shareLessons: true }

/** A store in a temp folder. `apps` may be changed while the test runs. */
export function store(t: Parameters<typeof tempFolder>[0], { guides = [] as Guide[], apps = {} as Record<string, typeof open>, folder = tempFolder(t) } = {}) {
  const switches: LessonSwitches = (app) => apps[app]
  const knowledge: Knowledge = openKnowledge({ folder, guides, switches })
  return { knowledge, folder, apps }
}

export type Facts = Parameters<Knowledge['save']>[1]

export const facts = (changes: Partial<Facts> = {}): Facts => ({ app: null, job: 'build', check: null, model: null, libraries: {}, ...changes })

export const search = (changes: Partial<Search> = {}): Search => ({
  app: 'mine',
  job: 'build',
  text: 'SqliteError: no such table: messages',
  libraries: {},
  cloud: true,
  maxCharacters: 4000,
  ...changes,
})

export const table = {
  title: 'Create the table before the first query',
  text: 'Run CREATE TABLE IF NOT EXISTS when the module opens the database. Otherwise the first visit fails with no such table: messages.',
}

export function save(knowledge: Knowledge, draft = table, changes: Partial<Facts> = {}, forbidden: string[] = []): Lesson {
  const result = knowledge.save(draft, facts(changes), forbidden)
  if ('refused' in result) throw new Error(result.refused)
  return result.saved
}

/** A lesson file as someone would write it by hand. */
export function writeLesson(folder: string, id: string, head: string, text: string): string {
  mkdirSync(join(folder, 'lessons'), { recursive: true })
  const file = join(folder, 'lessons', `${id}.md`)
  if (!head.startsWith('{') && !/^app:/m.test(head)) head += '\napp: everyone'
  writeFileSync(file, `---\n${head}\n---\n${text}\n`)
  return file
}
