import type { Checks } from '@studio/project'
import { WIDTH_OF } from '../../inside/results.ts'
import { assertBrowser, runBrowser, type Ran } from './browser.ts'
import { shortList } from './failures.ts'
import { judgeMissing, judgeTrial, undecided } from './judge-missing.ts'
import { openRooms } from './rooms.ts'
import { reasonsNotBuilt, testableCriteria, withoutTest } from './run.ts'
import { scopeProblems } from './scope.ts'
import { openSite } from './site.ts'
import { runStatic } from './static.ts'

/** Nothing is built, so what a test looks for isn't there, however long it waits. */
const PATIENCE_MS = 1000
/** A trial run waits for everything that is missing, one after the other. */
const TRIAL_PATIENCE_MS = 500

/** See `Checks` in `packages/project`. */
export const confirmFailing: Checks['confirmFailing'] = async (request, signal) => {
  signal?.throwIfAborted()
  await assertBrowser(request.copy)
  const refused = (problems: string[]) => ({ ok: problems.length === 0, problems: shortList(problems) })
  const outside = await scopeProblems(request, 'tests')
  if (outside.length > 0) return refused(outside)

  const { copy } = request
  const over = new AbortController()
  const stop = AbortSignal.any([over.signal, ...(signal ? [signal] : [])])
  const rooms = await openRooms(copy)
  const site = rooms.open('site').then((room) => openSite(copy, rooms, room, stop))
  site.catch(() => {})
  try {
    const { tests, testProblems, code } = await runStatic(request, rooms, stop)
    const testable = testableCriteria(request)
    // Whoever builds the part can't change its tests, so mistakes in them have to be found now.
    const problems = [...testProblems, ...withoutTest(request, testable, tests), ...code.filter((line) => line.startsWith('tests/'))]
    if (problems.length > 0) return refused(problems)
    const own = tests.filter(({ criterion }) => testable.includes(criterion))
    if (own.length === 0) return refused([])
    const broken = await site.then(() => [], reasonsNotBuilt)
    if (broken.length > 0) return refused(broken.map((reason) => `The project didn't work before these tests: ${reason}`))
    /** Waiting for what isn't there takes most of the time, so a test that failed at one width doesn't run at the other. */
    let left = own
    const runs: Ran[] = []
    for (const project of Object.keys(WIDTH_OF)) {
      if (left.length === 0) break
      const ran = await runBrowser(copy, await rooms.open(`browser-${runs.length}`), await site, { tests: left, projects: [project], pages: false, patienceMs: PATIENCE_MS, mostFailures: 0, trial: false }, stop)
      runs.push(ran)
      left = left.filter(({ file, title }) => ran.result?.tests.some((each) => each.file === file && each.title === title && each.status === 'passed'))
    }
    const { problems: useless, passing } = judgeMissing(own, runs)
    const open = useless.length > 0 ? [] : undecided(own, runs)
    if (open.length === 0) return { ...refused(useless), ...(passing.length > 0 && { passing }) }
    const [narrow] = Object.keys(WIDTH_OF)
    const trial = await runBrowser(copy, await rooms.open('browser-trial'), await site, { tests: open, projects: [narrow!], pages: false, patienceMs: TRIAL_PATIENCE_MS, mostFailures: 0, trial: true }, stop)
    return refused(judgeTrial(open, trial))
  } finally {
    over.abort(new Error('The round is over.'))
    await site.then((each) => each.stop(), () => {})
    await rooms.close()
  }
}
