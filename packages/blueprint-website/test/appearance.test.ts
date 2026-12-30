import type { Plan, Task } from '@studio/project'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { ReadTest } from '../inside/read-tests.ts'
import { WIDTH_OF } from '../inside/results.ts'
import { appearanceFailures } from '../src/checks/appearance.ts'
import { treeOf } from '../src/checks/git.ts'
import type { Part } from '../src/checks/pictures.ts'
import type { Shot } from '../src/checks/shots.ts'
import { commit, requestFor, repositoryWith, task as habits } from './check-request.ts'
import { png } from './png.ts'
import { write } from './project.ts'

const read = (criterion: string): ReadTest => ({ file: `tests/acceptance/${criterion.split('.')[0]}.spec.ts`, line: 1, title: `${criterion}: x`, criterion, positives: [], steps: 1 })
const tests = [read('R2.1'), read('R1.1')]
const made = new Map<string, Buffer>()
function picture(width: number, marks = 0): Buffer {
  const key = `${width} ${marks}`
  if (!made.has(key)) made.set(key, png(width, 200, (x, y) => (y >= 100 && y < 100 + marks ? [0, 0, 0] : [255, 255, (x + y) % 2])))
  return made.get(key)!
}
const first: Task = { ...habits, id: 'T1', criteria: ['R2.1'], module: 'forms' }
const usualMain = { x: 0, y: 20, width: 390, height: 180 }

interface Case { now?: number; before?: number | null; accepted?: number | null; path?: string; main?: Part; task?: Partial<Task>; evidence?: string; bytes?: Buffer }

/** T1 made R2.1 and is finished. The numbers say how many rows are marked in its picture: when it was accepted, before this task, and now. */
async function look(t: TestContext, { now = 0, before = 0, accepted = 0, path = '/', main = usualMain, task = {}, evidence, bytes }: Case) {
  const files = Object.keys(WIDTH_OF).map((project) => ({ file: `R2.1-${WIDTH_OF[project]}.png`, width: WIDTH_OF[project]!, label: 'x' }))
  const { copy, base } = repositoryWith(t, { 'src/app/page.tsx': '1', 'src/app/stats/page.tsx': '1' }, (folder) => {
    if (accepted === null) return
    write(folder, { 'studio/evidence/T1/result.json': evidence ?? JSON.stringify({
      task: 'T1', title: 'x', module: 'forms', criteria: [{ id: 'R2.1', outcome: 'passed', tests: ['x'], screenshots: files, recording: null }], checks: [],
      builtBy: { model: 'x', agentModel: null, attempts: 1 }, costUsd: null, hints: [], finishedAt: '2026-12-29T10:00:00.000Z',
    }) })
    for (const { file, width } of files) writeFileSync(join(folder, 'studio/evidence/T1', file), picture(width, accepted))
  })
  commit(copy)
  const shotsWith = (marks: number, isNow = false, own?: Buffer) => ({
    has: () => true,
    get: (project: string, { title }: { title: string }): Shot | undefined => ({ bytes: own ?? picture(WIDTH_OF[project]!, marks), seen: { path: title.startsWith('R2') ? path : '/stats', main: { ...(isNow ? main : usualMain), width: WIDTH_OF[project]! }, accessibility: [] } }),
  })
  const asked: string[][] = []
  const plan: Plan = { tasks: [first, habits] }
  const failures = await appearanceFailures({
    request: { ...requestFor(t, copy, base, { files: ['src/app/stats/'], criteria: ['R1.1'], ...task }), plan, finished: ['T1'] },
    tree: await treeOf(copy, 'HEAD'), tests, shots: shotsWith(now, true, bytes),
    showBefore: async (some) => { asked.push(some.map(({ criterion }) => criterion)); return before === null ? { has: () => false, get: () => undefined } : shotsWith(before) },
  })
  return { failures, asked }
}

test('a finished page may only change its look as planned', async (t) => {
  assert.deepEqual(await look(t, {}), { failures: [], asked: [] })
  const { failures, asked } = await look(t, { now: 9 })
  assert.deepEqual(asked, [['R2.1']])
  assert.equal(failures.length, 2)
  assert.match(failures[0]!, /^src\/app\/page\.tsx:1 \[390 px\] \/ looks different after "R2\.1: x": 5% of the page changed, from 100 to 109 px below the top\. This task plans no change there\. .*src\/app\/stats\/page\.tsx/)
  for (const task of [{ files: ['src/app/page.tsx'] }, { files: ['src/app/layout.tsx'] }, { names: [{ page: '/', role: 'button', name: 'Add' }] }]) assert.deepEqual(await look(t, { now: 9, task }), { failures: [], asked: [] })
  // Where the task's own tests end is what it's about.
  assert.deepEqual((await look(t, { now: 9, path: '/stats' })).failures, [])
})

test('only a difference to the project before this task counts, and nothing is skipped', async (t) => {
  assert.deepEqual(await look(t, { now: 9, before: 9 }), { failures: [], asked: [['R2.1']] }) // Another day or computer.
  assert.equal((await look(t, { now: 9, before: null })).failures.length, 2)
  // Without accepted pictures, the project before the task shows how it was.
  for (const each of [{ accepted: null }, { evidence: '{' }]) {
    assert.deepEqual(await look(t, { ...each, now: 9, before: 9 }), { failures: [], asked: [['R2.1']] })
    assert.equal((await look(t, { ...each, now: 9 })).failures.length, 2)
  }
  // A page can't hide a change by saying that its own part is tiny.
  assert.equal((await look(t, { now: 9, main: { ...usualMain, height: 1 } })).failures.length, 2)
  // A picture that can't be read is a difference, and no error.
  assert.equal((await look(t, { bytes: picture(390).subarray(0, 60) })).failures.length, 2)
})
