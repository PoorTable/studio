import type { Checks, CheckRequest, CriterionResult } from '@studio/project'
import type { ReadTest } from '../../inside/read-tests.ts'
import { WIDTH_OF, type UnitResult } from '../../inside/results.ts'
import { appearanceFailures } from './appearance.ts'
import { assertBrowser, runBrowser, type Ran } from './browser.ts'
import { buildFailures, siteErrors } from './build-output.ts'
import { textAt, treeOf } from './git.ts'
import { judgeAccessibility, judgeBrowser } from './judge-browser.ts'
import { judgeUnit } from './judge-unit.ts'
import { readFixedPages } from './pages.ts'
import { keepRecordings, worthRecording } from './recording.ts'
import { openRooms, programIn, runIn, type Rooms } from './rooms.ts'
import { goThrough } from './round.ts'
import { scopeProblems } from './scope.ts'
import { criteriaResults, shotsOf } from './shots.ts'
import { NotBuilt, openSite, type Site } from './site.ts'
import { copyTests, runStatic } from './static.ts'

const UNIT_TIME_LIMIT_MS = 3 * 60_000
const PATIENCE_MS = 5000
/** Enough for an agent to work on, and every one of them takes time. */
const MOST_FAILURES = 10

/** See `Checks` in `packages/project`. */
export const run: Checks['run'] = async (request, onResult, signal) => {
  signal?.throwIfAborted()
  await assertBrowser(request.copy)
  const { copy, base, task, evidence } = request
  const over = new AbortController()
  const stop = AbortSignal.any([over.signal, ...(signal ? [signal] : [])])
  const running: Promise<unknown>[] = []
  /** Starts something now that a later step waits for. */
  const start = <Result>(work: Promise<Result>): Promise<Result> => {
    work.catch(() => {})
    running.push(work)
    return work
  }
  const rooms = await openRooms(copy)
  const testable = testableCriteria(request)
  let criteria: CriterionResult[] = task.criteria.map((id) => ({ id, outcome: 'not-tested', tests: [], screenshots: [], recording: null }))

  try {
    const tree = await treeOf(copy, 'HEAD')
    /** These read or run different things in rooms of their own, so they run side by side. Only what passed the scope check gets here. */
    const begin = () => ({
      read: start(runStatic(request, rooms, stop)),
      unit: start(unitFailures(copy, [...tree.keys()], rooms, stop)),
      site: start(rooms.open('site').then((room) => openSite(copy, rooms, room, stop))),
    })
    let work: ReturnType<typeof begin>
    let ran: Ran
    let shots: Awaited<ReturnType<typeof shotsOf>>

    const checks = await goThrough({
      scope: async () => {
        const problems = await scopeProblems(request)
        if (problems.length === 0) work = begin()
        return problems
      },
      code: async () => {
        const [{ code }, broken] = await Promise.all([work.read, work.site.then(() => [], reasonsNotBuilt)])
        const places = new Set(code.map((line) => line.split(' ')[0]))
        return [...code, ...broken.filter((line) => !places.has(line.split(' ')[0]))]
      },
      modules: async () => (await work.read).modules,
      design: async () => (await work.read).design,
      unit: () => work.unit,
      acceptance: async () => {
        const { tests, testProblems } = await work.read
        const problems = [...testProblems, ...withoutTest(request, [...new Set([...testable, ...request.tested])], tests)]
        if (problems.length > 0) return problems
        const [site, room] = await Promise.all([work.site, rooms.open('browser')])
        const pages = await readFixedPages(tree.keys(), (file) => textAt(copy, tree, file))
        ran = await start(runBrowser(copy, room, site, { tests, projects: Object.keys(WIDTH_OF), pages: true, patienceMs: PATIENCE_MS, mostFailures: MOST_FAILURES, trial: false }, stop))
        shots = await shotsOf(ran, tests)
        const { failures, failed } = judgeBrowser({ tests, pages, ran, shown: shots })
        criteria = await criteriaResults(evidence, task.criteria, testable, tests, failed, shots)
        // The site may say why a page didn't show what a test looked for. An error that no test noticed is still one.
        return [...failures, ...siteErrors(site.printed())]
      },
      accessibility: async () => judgeAccessibility(ran.result!, [...tree.keys()]),
      appearance: async () => {
        const [{ tests }, site] = await Promise.all([work.read, work.site])
        const chosen = worthRecording(testable, tests)
        const [failures, recorded] = await Promise.all([
          start(appearanceFailures({ request, tree, tests, shots, showBefore: (some) => showBefore(copy, base, rooms, some, stop) })),
          chosen.length > 0 ? start(rooms.open('recording').then((room) => runBrowser(copy, room, site, { tests: chosen, projects: ['recording'], pages: false, patienceMs: PATIENCE_MS, mostFailures: 0, trial: false }, stop))) : undefined,
        ])
        if (failures.length === 0 && recorded) criteria = await keepRecordings(evidence, criteria, chosen, recorded)
        return failures
      },
    }, onResult)
    return { checks, criteria }
  } finally {
    over.abort(new Error('The round is over.'))
    // Nothing may still run when its room goes.
    await Promise.allSettled(running.map(async (each) => ((await each) as Partial<Site> | undefined)?.stop?.()))
    await rooms.close()
  }
}

/** The criteria of a task that a test can judge. The others are for a person. */
export function testableCriteria({ task, brief }: CheckRequest): string[] {
  const byHand = new Set(brief.requirements.flatMap(({ criteria }) => criteria).filter(({ test }) => test === 'by-hand').map(({ id }) => id))
  return task.criteria.filter((id) => !byHand.has(id))
}

export function withoutTest({ brief }: CheckRequest, testable: string[], tests: ReadTest[]): string[] {
  const words = new Map(brief.requirements.flatMap(({ criteria }) => criteria).map(({ id, text }) => [id, text]))
  return testable.filter((id) => !tests.some(({ criterion }) => criterion === id))
    .map((id) => `tests/acceptance/${id.split('.')[0]}.spec.ts:1 There is no test for ${id}${words.has(id) ? ` (${words.get(id)})` : ''}. Its title has to start with "${id}: ".`)
}

/** What an agent can do about a site that doesn't start. Anything else is Studio's own problem. */
export function reasonsNotBuilt(error: unknown): string[] {
  if (error instanceof NotBuilt) return buildFailures(error.output)
  throw error
}

async function unitFailures(copy: string, files: string[], rooms: Rooms, signal: AbortSignal): Promise<string[]> {
  const tests = files.filter((file) => /^src\/.*\.test\.tsx?$/.test(file))
  if (tests.length === 0) return []
  const room = await rooms.open('unit')
  const { result, ...ended } = await runIn(room, ['node', '--disable-sigusr1', programIn(copy, 'vitest/vitest.mjs'), 'run', '--config', '.studio/unit.config.ts', '--configLoader', 'native'], { timeLimitMs: UNIT_TIME_LIMIT_MS, signal })
  return judgeUnit(tests, result as UnitResult | undefined, ended)
}

/** Pictures of the same tests on the project as it was before the task. None if that can't be built, so nothing excuses a difference. */
async function showBefore(copy: string, base: string, rooms: Rooms, tests: ReadTest[], signal: AbortSignal): Promise<Awaited<ReturnType<typeof shotsOf>>> {
  const [siteRoom, room, now] = await Promise.all([rooms.open('site-before', base), rooms.open('browser-before', base), rooms.open('tests-now')])
  await copyTests(now.folder, room.folder)
  const site = await openSite(copy, rooms, siteRoom, signal).catch((error) => {
    if (error instanceof NotBuilt) return null
    throw error
  })
  if (!site) return { has: () => false, get: () => undefined }
  try {
    return await shotsOf(await runBrowser(copy, room, site, { tests, projects: Object.keys(WIDTH_OF), pages: false, patienceMs: PATIENCE_MS, mostFailures: 0, trial: false }, signal), tests)
  } finally {
    await site.stop()
  }
}
