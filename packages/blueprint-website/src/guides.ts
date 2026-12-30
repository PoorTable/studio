import type { Guide } from '@studio/project'
import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const FOLDER = join(import.meta.dirname, '../guides')

/**
 * Each file starts with a head of `name: value` lines between two `---`: title, library, major and
 * source. The rest is the text. The file name is the id.
 */
export const guides: Guide[] = readdirSync(FOLDER).filter((name) => name.endsWith('.md')).toSorted().map((name) => {
  const [, head = '', text = ''] = /^---\n([^]*?)\n---\n([^]*)$/.exec(readFileSync(join(FOLDER, name), 'utf8')) ?? []
  const values = Object.fromEntries(head.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]))
  const { title = '', library = '', major, source = '' } = values
  return { id: basename(name, '.md'), title, text: text.trim(), library, major: Number(major), source }
})
