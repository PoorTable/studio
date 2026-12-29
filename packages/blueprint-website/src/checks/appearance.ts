import { TaskEvidence, type CheckRequest } from '@studio/project'
import type { ReadTest } from '../../inside/read-tests.ts'
import { WIDTH_OF } from '../../inside/results.ts'
import { git, textAt, type Entry, type Tree } from './git.ts'
import { pageFor } from './pages.ts'
import { differenceIn, readPicture, type Difference, type Part, type Picture } from './pictures.ts'
import type { Shot, shotsOf } from './shots.ts'

/** Less than this is a time of day or the like, and not a change of the look. */
const SAME_ENOUGH = 0.002

type Shots = Awaited<ReturnType<typeof shotsOf>>
interface Compared { test: ReadTest; project: string; page: string; shot: Shot }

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
  const changed: Compared[] = []
  for (const { criterion, project, file } of (await Promise.all(request.finished.map((id) => acceptedPictures(request, tree, id)))).flat()) {
    const test = tests.find((each) => each.criterion === criterion)
    const shot = test && shots.get(project, test)
    if (!test || !shot) continue
    const page = pageFor(shot.seen.path, tree.keys()) ?? shot.seen.path
    if (planned.has(page)) continue
    const accepted = file && await git(request.copy, ['cat-file', 'blob', file.hash])
    if (!accepted || (!accepted.equals(shot.bytes) && difference(accepted, shot))) changed.push({ test, project, page, shot })
  }
  if (changed.length === 0) return []
  const before = await showBefore([...new Set(changed.map(({ test }) => test))])
  const different = changed.flatMap((each) => {
    const old = before.get(each.project, each.test)
    const found = old ? difference(old.bytes, each.shot, old.seen.main) : { share: 1, from: 0, to: each.shot.seen.main?.height ?? 0 }
    return found ? [{ ...each, ...found }] : []
  })
  // One change shows in every picture of its page, so the largest difference speaks for all of them.
  return [...Map.groupBy(different, ({ page, project }) => `${page} ${project}`).values()].map((group) => {
    const { page, project, shot, test, share, from, to } = group.reduce((a, b) => (b.share > a.share ? b : a))
    return `${page}:1 [${project}] ${shot.seen.path} looks different after "${test.title}"${group.length > 1 ? ` and ${group.length - 1} more` : ''}: ${Math.max(1, Math.round(share * 100))}% of the page changed, from ${Math.round(from)} to ${Math.round(to)} px below the top. This task plans no change there. It may change how these look: ${[...planned].join(', ') || 'no finished page'}. Keep the rest as it was.`
  })
}

/** The accepted picture of each criterion of a finished task at each width. One without a file has to be looked at again. */
async function acceptedPictures({ copy, plan }: CheckRequest, tree: Tree, id: string): Promise<{ criterion: string; project: string; file: Entry | undefined }[]> {
  const folder = `studio/evidence/${id}`
  const evidence = readEvidence(await textAt(copy, tree, `${folder}/result.json`))
  const criteria = evidence?.criteria ?? (plan.tasks.find((each) => each.id === id)?.criteria ?? []).map((each) => ({ id: each, screenshots: [] }))
  return criteria.flatMap(({ id: criterion, screenshots }) => Object.entries(WIDTH_OF).map(([project, width]) => {
    const file = tree.get(`${folder}/${screenshots.find((each) => each.width === width)?.file}`)
    return { criterion, project, file: file?.mode.startsWith('100') ? file : undefined }
  }))
}

function readEvidence(text: string): TaskEvidence | undefined {
  try {
    return TaskEvidence.parse(JSON.parse(text))
  } catch {
    return undefined
  }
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

/**
 * With `oldMain`, only the page's own part counts, because a header or footer is on every page and can
 * only change as planned. Without it, the whole picture does: an accepted one doesn't say where that part is.
 */
function difference(old: Buffer, { bytes, seen: { main } }: Shot, oldMain: Part | null = null): Difference | null {
  let pictures: Picture[]
  try {
    pictures = [readPicture(old), readPicture(bytes)]
  } catch {
    return { share: 1, from: 0, to: 0 } // Nobody can say that it looks the same.
  }
  const [a, b] = pictures as [Picture, Picture]
  const whole = (each: Picture) => ({ x: 0, y: 0, width: each.width, height: each.height })
  const found = main && oldMain ? differenceIn(a, oldMain, b, main) : differenceIn(a, whole(a), b, whole(b))
  return found && found.share > SAME_ENOUGH ? found : null
}
