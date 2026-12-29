import type { Checks } from '@studio/project'
import { assertBrowser, runBrowser } from './browser.ts'
import { shortList } from './failures.ts'
import { openRooms } from './rooms.ts'
import { reasonsNotBuilt, testableCriteria, withoutTest } from './run.ts'
import { scopeProblems } from './scope.ts'
import { openSite } from './site.ts'
import { runStatic } from './static.ts'
import { judgeMissing } from './judge-missing.ts'

/** Nothing is built, so what a test looks for isn't there, however long it waits. */
const PATIENCE_MS = 1500

/** See `Checks` in `packages/project`. */
export const confirmFailing: Checks['confirmFailing'] = async (request, signal) => {
  signal?.throwIfAborted()
  assertBrowser(request.copy)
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
    const ran = await runBrowser(copy, await rooms.open('browser'), await site, { tests: own, isRecording: false, pages: false, patienceMs: PATIENCE_MS, mostFailures: 0 }, stop)
    return refused(judgeMissing(own, ran))
  } finally {
    over.abort(new Error('The round is over.'))
    await site.then((each) => each.stop(), () => {})
    await rooms.close()
  }
}
