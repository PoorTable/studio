import { parseAs, TaskEvidence, type CheckRequest } from '@studio/project'
import type { ReadTest } from '../../inside/read-tests.ts'
import { WIDTH_OF } from '../../inside/results.ts'
import { git, textAt, type Tree } from './git.ts'
import { byPlace, type Problem } from './judge-browser.ts'
import { pageFor } from './pages.ts'
import { differenceIn, readPicture, type Part } from './pictures.ts'
import type { Shot, shotsOf } from './shots.ts'

/** Less than this is a time of day or the like, and not a change of the look. */
const SAME_ENOUGH = 0.002

type Shots = Awaited<ReturnType<typeof shotsOf>>
interface Compared { test: ReadTest; project: string; page: string; shot: Shot; accepted: Buffer }

/**
 * Finished pages that look different, although this task doesn't plan a change there. Dates and other
 * computers change pictures too. So when a page doesn't look like its accepted picture, `showBefore`
 * takes the same picture of the project as it was before the task, and only a difference to that counts.
 */
export async function appearanceFailures({ request, tree, tests, shots, showBefore }: {
  request: CheckRequest
  tree: Tree
  tests: ReadTest[]
  shots: Shots
  showBefore(tests: ReadTest[]): Promise<Shots>
}): Promise<string[]> {
  const planned = plannedPages(request, tree, tests, shots)
  const all = (await Promise.all(request.finished.map((id) => acceptedPictures(request, tree, id)))).flat().flatMap(({ criterion, project, file }): Omit<Compared, 'accepted'> & { file: string } | [] => {
    const test = tests.find((each) => each.criterion === criterion)
    const shot = test && shots.get(project, test)
    const page = shot && (pageFor(shot.seen.path, tree.keys()) ?? shot.seen.path)
    return test && shot && page && !planned.has(page) ? { test, project, page, shot, file } : []
  })
  const changed: Omit<Compared, 'accepted'>[] = []
  for (const each of all) {
    const accepted = await git(request.copy, ['cat-file', 'blob', tree.get(each.file)!.hash])
    if (!accepted.equals(each.shot.bytes) && difference(accepted, undefined, each.shot)) changed.push(each)
  }
  if (changed.length === 0) return []
  const before = await showBefore([...new Set(changed.map(({ test }) => test))])
  return byPlace(changed.flatMap(({ test, project, page, shot }): Problem[] => {
    const old = before.get(project, test)
    const found = old ? difference(old.bytes, old.seen.main, shot) : { share: 1, from: 0, to: 0 }
    if (!found) return []
    const where = old ? `, in ${Math.max(1, Math.round(found.share * 100))}% of it, from ${found.from} to ${found.to} px below the top` : ''
    return [{ place: `${page}:1`, width: project, text: `${shot.seen.path} looks different after "${test.title}"${where}. This task plans no change there. It may change how these look: ${[...planned].join(', ') || 'no finished page'}. Keep the rest as it was.` }]
  }))
}

/** Pictures of finished tasks as they were accepted. */
async function acceptedPictures({ copy }: CheckRequest, tree: Tree, id: string): Promise<{ criterion: string; project: string; file: string }[]> {
  const folder = `studio/evidence/${id}`
  const text = await textAt(copy, tree, `${folder}/result.json`)
  const evidence = text === '' ? undefined : parseAs(TaskEvidence, text)
  return (evidence?.criteria ?? []).flatMap(({ id: criterion, screenshots }) => screenshots.flatMap(({ file, width }) => {
    const project = Object.keys(WIDTH_OF).find((each) => WIDTH_OF[each] === width)
    return project && tree.get(`${folder}/${file}`)?.mode.startsWith('100') ? [{ criterion, project, file: `${folder}/${file}` }] : []
  }))
}

/** Pages whose look the plan lets this task change: its files, the pages of its named parts, and those its own criteria are about. */
function plannedPages({ task }: CheckRequest, tree: Tree, tests: ReadTest[], shots: Shots): Set<string> {
  const pages = [...tree.keys()].filter((file) => /^src\/app\/(?:.*\/)?page\.tsx$/.test(file))
  const planned = new Set(pages.filter((page) => task.files.some((file) => page === file || page.startsWith(file.replace(/(?:(?:layout|template)\.tsx|\/?)$/, '/').replace(/\/+$/, '/')))))
  const add = (path: string) => {
    const page = pageFor(path, pages)
    if (page) planned.add(page)
  }
  task.names.forEach(({ page }) => add(page))
  for (const test of tests.filter(({ criterion }) => task.criteria.includes(criterion))) for (const project of Object.keys(WIDTH_OF)) add(shots.get(project, test)?.seen.path ?? '?')
  return planned
}

/** Only the page's own part counts. Its header and footer are the same everywhere, and can only change as planned. */
function difference(old: Buffer, oldMain: Part | null | undefined, now: Shot): ReturnType<typeof differenceIn> {
  const [a, b] = [readPicture(old), readPicture(now.bytes)]
  const whole = (each: { width: number; height: number }) => ({ x: 0, y: 0, width: each.width, height: each.height })
  const main = now.seen.main
  // An accepted picture doesn't say where its own part is. With the same size, it's at the same place.
  const partOfOld = oldMain ?? (oldMain === undefined && a.width === b.width && a.height === b.height ? main : null)
  const found = main && partOfOld ? differenceIn(a, partOfOld, b, main) : differenceIn(a, whole(a), b, whole(b))
  return found && found.share > SAME_ENOUGH ? found : null
}
