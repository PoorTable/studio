import type { CriterionResult } from '@studio/project'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ReadTest } from '../../inside/read-tests.ts'
import { WIDTH_OF, type Seen } from '../../inside/results.ts'
import type { Ran } from './browser.ts'
import { sizeOf } from './pictures.ts'

type Named = Pick<ReadTest, 'file' | 'title'>
export interface Shot { bytes: Buffer; seen: Seen }

/** The pictures of one run that really are pictures in the right width. */
export async function shotsOf(ran: Ran, tests: Named[]): Promise<{ has(project: string, test: Named): boolean; get(project: string, test: Named): Shot | undefined }> {
  const key = (project: string, { file, title }: Named) => JSON.stringify([project, file, title])
  const seen = new Map(ran.result?.tests.map((each) => [key(each.project, each), each.seen]))
  const shots = new Map<string, Shot>()
  await Promise.all(tests.flatMap((test) => Object.entries(WIDTH_OF).map(async ([project, width]) => {
    const bytes = await ran.file('png', project, test)
    const about = seen.get(key(project, test))
    if (bytes && about && sizeOf(bytes)?.width === width) shots.set(key(project, test), { bytes, seen: about })
  })))
  return { has: (project, test) => shots.has(key(project, test)), get: (project, test) => shots.get(key(project, test)) }
}

/** What the tests showed about each criterion of a task. Pictures go into the evidence folder under names of Studio's own. */
export async function criteriaResults(evidence: string, criteria: string[], testable: string[], tests: ReadTest[], failed: Set<string>, shots: Awaited<ReturnType<typeof shotsOf>>): Promise<CriterionResult[]> {
  return Promise.all(criteria.map(async (id): Promise<CriterionResult> => {
    const own = tests.filter(({ criterion }) => criterion === id && testable.includes(id))
    if (own.length === 0) return { id, outcome: 'not-tested', tests: [], screenshots: [], recording: null }
    const outcome = own.some(({ title }) => failed.has(title)) ? 'failed' : 'passed'
    const screenshots: CriterionResult['screenshots'] = []
    for (const [project, width] of Object.entries(WIDTH_OF)) {
      const shot = shots.get(project, own[0]!)
      if (!shot || outcome === 'failed') continue
      const file = `${id}-${width}.png`
      await writeFile(join(evidence, file), shot.bytes)
      screenshots.push({ file, width, label: withoutId(own[0]!.title) })
    }
    return { id, outcome, tests: own.map(({ title }) => title), screenshots, recording: null }
  }))
}

const withoutId = (title: string) => title.replace(/^(?:.* › )?R\d+\.\d+:?\s*/, '')
