import type { CriterionResult } from '@studio/project'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ReadTest } from '../../inside/read-tests.ts'
import type { Ran } from './browser.ts'

const WEBM = Buffer.from('1a45dfa3', 'hex')

/** For each requirement of a task, the test that has the most to show. */
export function worthRecording(criteria: string[], tests: ReadTest[]): ReadTest[] {
  const own = Map.groupBy(tests.filter(({ criterion }) => criteria.includes(criterion)), ({ criterion }) => criterion.split('.')[0]!)
  return [...own.values()].map((group) => group.reduce((a, b) => (b.steps > a.steps ? b : a)))
}

/** Puts the recordings into the evidence folder, next to the criterion that each one shows. One that didn't work is left out. */
export async function keepRecordings(evidence: string, criteria: CriterionResult[], recorded: ReadTest[], ran: Ran): Promise<CriterionResult[]> {
  const files = new Map<string, string>()
  for (const test of recorded) {
    const isGood = ran.result?.tests.some(({ project, file, title, status }) => project === 'recording' && file === test.file && title === test.title && status === 'passed')
    const bytes = isGood ? await ran.file('webm', 'recording', test) : undefined
    if (!bytes?.subarray(0, 4).equals(WEBM)) continue
    const file = `${test.criterion}.webm`
    await writeFile(join(evidence, file), bytes)
    files.set(test.criterion, file)
  }
  return criteria.map((each) => ({ ...each, recording: files.get(each.id) ?? null }))
}
