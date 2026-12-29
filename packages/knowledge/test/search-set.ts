// Fills a store with the items of `search-set.yaml` and counts how its searches come out.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Guide } from '@studio/project'
import { parse } from 'yaml'
import { store, writeLesson } from './fixture.ts'

export interface SampleSearch { text: string; want: string[]; also?: string[]; aside?: boolean }
type Item = { id: string; title: string; text: string; guide?: boolean; library: string; major: number }

const set = parse(readFileSync(fileURLToPath(new URL('search-set.yaml', import.meta.url)), 'utf8')) as
  { libraries: Record<string, number>; items: Item[]; searches: SampleSearch[] }

export const items = set.items
export const searches = set.searches

export function score(t: Parameters<typeof store>[0], chosen: SampleSearch[]) {
  const guides: Guide[] = set.items.filter((item) => item.guide)
    .map(({ id, title, text, library, major }) => ({ id, title, text, library, major, source: 'search set' }))
  const { knowledge, folder } = store(t, { guides })
  for (const { id, title, text, guide } of set.items) {
    if (!guide) writeLesson(folder, id, JSON.stringify({ title, app: 'everyone', libraries: set.libraries }), text)
  }
  const result = { wanted: 0, found: 0, first: 0, given: 0, wrong: 0, empty: 0, rightlyEmpty: 0, misses: [] as string[] }
  for (const { text, want, also = [] } of chosen) {
    const hints = knowledge.find({ app: 'a', job: 'build', text, libraries: set.libraries, cloud: true, maxCharacters: 4000 }).map((hint) => hint.id)
    const found = want.filter((id) => hints.includes(id))
    const wrong = hints.filter((id) => !want.includes(id) && !also.includes(id))
    result.wanted += want.length
    result.found += found.length
    result.first += want.includes(hints[0] ?? '') ? 1 : 0
    result.given += hints.length
    result.wrong += wrong.length
    if (want.length === 0) {
      result.empty += 1
      result.rightlyEmpty += hints.length === 0 ? 1 : 0
    }
    if (found.length < want.length || wrong.length > 0) result.misses.push(`${text}\n    wanted ${want.join(', ') || 'nothing'}; got ${hints.join(', ') || 'nothing'}`)
  }
  return result
}

export const summary = (name: string, r: ReturnType<typeof score>) =>
  `${name}: right answers found ${r.found}/${r.wanted} (first ${r.first}), wrong ones given ${r.wrong} of ${r.given} given, correct "nothing" ${r.rightlyEmpty}/${r.empty}`
