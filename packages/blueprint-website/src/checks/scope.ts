import type { CheckRequest } from '@studio/project'
import { changesBetween, git, textAt, treeOf, type Tree } from './git.ts'
import { packageProblems } from './packages.ts'
import { testFile } from './test-file.ts'

const LARGEST_FILE = 5_000_000
const PACKAGE_FILES = ['package.json', 'package-lock.json']
/** Files that tools and agents pick up by their name, wherever they lie. */
const STEERS_TOOLS = /(?:^|\/)(?:node_modules\/|(?:package|package-lock|[tj]sconfig[^/]*)\.json$|(?:AGENTS|CLAUDE|GEMINI)\.md$|[^/]+\.config\.[cm]?[jt]s$)/i
/** Files that a page only shows. */
const SHOWN = /^[^.]+\.(?:avif|gif|ico|jpe?g|mp3|mp4|pdf|png|svg|webm|webp|woff2)$/
/** What the checks can read, or what holds no code. Everything else in a part of the site would escape them. */
const CHECKED = /\.(?:tsx?|css|sql|json|md|txt|avif|gif|ico|jpe?g|mp3|mp4|pdf|png|svg|webm|webp|woff2)$/
/** Other ways to write a script or a style. Next.js takes them, and the checks don't. */
const OTHER_SCRIPT = /\.(?:[cm]?jsx?|[cm]ts|mdx)$/i
const ROUTE = /^src\/app\/(?:.*\/)?route\.tsx?$/
const UNIT_TEST = /\.test\.tsx?$/
const MIGRATION = /^src\/features\/[^/]+\/migrations\//

interface Work { request: CheckRequest; before: Tree; after: Tree; only: 'tests' | undefined }

/**
 * What a task changed and wasn't allowed to. Compares two commits and runs nothing of the project.
 * With `only`, for a job that writes tests, nothing else may have changed.
 */
export async function scopeProblems(request: CheckRequest, only?: 'tests'): Promise<string[]> {
  const { copy, base, task } = request
  const [before, after] = await Promise.all([treeOf(copy, base), treeOf(copy, 'HEAD')])
  const work = { request, before, after, only }
  const changed = changesBetween(before, after)
  const problems = [...changed.flatMap((path) => {
    const problem = (after.has(path) ? kindProblem(path, after) : undefined) ?? placeProblem(path, work)
    return problem ? [`${path.replaceAll(/\p{C}/gu, '�')}: ${problem}`] : []
  }), ...sameNames(changed, after)]
  if (task.components.length > 0 && changed.includes('src/ui/index.ts')) {
    problems.push(...indexProblems(await textAt(copy, before, 'src/ui/index.ts'), await textAt(copy, after, 'src/ui/index.ts'), task.components))
  }
  if (task.packages.length > 0 && changed.some((path) => PACKAGE_FILES.includes(path))) {
    const read = (tree: Tree) => Promise.all(PACKAGE_FILES.map((path) => textAt(copy, tree, path)))
    problems.push(...packageProblems(await read(before), await read(after), task.packages))
  }
  // Some of what is refused above, such as Git's own settings, can make a fresh copy look changed.
  if (problems.length === 0 && (await git(copy, ['status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=all'])).length > 0) {
    throw new Error("The copy to check holds changes that aren't saved as a commit, so nothing would look at them.")
  }
  return problems
}

/** What is wrong with a file wherever it lies. */
function kindProblem(path: string, tree: Tree): string | undefined {
  const { mode, size } = tree.get(path)!
  if (mode === '120000') return "This is a link, and links can lead anywhere. Put a real file here, or remove it."
  if (mode === '160000') return 'This is another repository inside the project. Remove it, or add its files as ordinary ones.'
  if (!/^[\w.()[\]@ /-]+$/.test(path)) return 'Use only letters, digits, dashes and dots in the names of files.'
  if (size > LARGEST_FILE) return `This file is ${(size / 1e6).toFixed(1)} MB. The most is ${LARGEST_FILE / 1e6} MB.`
  return undefined
}

function placeProblem(path: string, { request: { task, plan }, before, only }: Work): string | undefined {
  const requirements = new Set(task.criteria.map((id) => id.split('.')[0]!))
  if ([...requirements].some((each) => testFile(each) === path)) return undefined
  if (path.startsWith('tests/acceptance/')) return 'Tests of another task stay as they are. Undo this.'
  if (only === 'tests') return `This job writes only the tests: ${[...requirements].map(testFile).join(', ')}. Undo this.`
  if (path.startsWith('studio/')) return 'Only Studio writes in studio/. Undo this.'

  if (MIGRATION.test(path) && before.has(path)) return 'A migration that exists has already run on saved data, so it stays as it is. Undo this and add a new file with the next number.'
  // A task that also makes older criteria true again follows words that have changed, so old unit tests can be wrong.
  const planned = plan.tasks.find(({ id }) => id === task.id)?.criteria ?? task.criteria
  if (UNIT_TEST.test(path) && before.has(path) && task.criteria.every((id) => planned.includes(id))) {
    return 'Tests of an earlier task stay as they are. Undo this, and put new tests into a file of your own.'
  }

  const module = /^src\/features\/([^/]+)\//.exec(path)?.[1]
  const isPlanned = module === task.module || task.files.some((file) => path === file || path.startsWith(file.replace(/\/?$/, '/')))
  if (isPlanned) {
    if (/(?:^|\/)\./.test(path)) return 'Hidden files can change how tools work, so they are refused. Remove it.'
    if (STEERS_TOOLS.test(path)) return 'Files with this name change how tools work, so they are refused. Remove it.'
    if (OTHER_SCRIPT.test(path)) return 'Scripts end in .ts, or in .tsx when they hold components, because the checks read only those. Rename it, and give it types.'
    if (ROUTE.test(path) && !task.files.includes(path)) return 'The plan lists no route.ts here. What it answers would be a page that nothing checks. Build it as page.tsx, and change data in a Server Action.'
    return CHECKED.test(path) ? undefined : 'Nothing checks files of this kind. Use .tsx, .ts and .module.css, and put what a page shows into public/.'
  }
  if (module) return `This belongs to "${module}", and this task may change only "${task.module}". Undo this.`
  if (path.startsWith('src/ui/')) return componentProblem(path, task.components, before)
  if (PACKAGE_FILES.includes(path)) return task.packages.length > 0 ? undefined : 'The plan adds no package to this task. Undo this and do it without one.'
  if (path.startsWith('public/')) {
    if (path.startsWith(`public/${task.module}/`) && SHOWN.test(path)) return undefined
    return `Pictures and other files to show go into public/${task.module}/. Pages, styles and scripts don't belong there, because nothing checks them.`
  }
  const allowed = [`src/features/${task.module}/`, `public/${task.module}/`, ...task.files, ...(task.components.length > 0 ? ['the new components in src/ui/'] : [])]
  return `This is not part of this task. It may change ${allowed.join(', ')}. Undo this.`
}

const fileOf = (component: string) => component.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-').toLowerCase()

function componentProblem(path: string, components: string[], before: Tree): string | undefined {
  if (path === 'src/ui/index.ts' && components.length > 0) return undefined
  if (before.has(path)) return "The shared components can't change. Undo this, and use them as they are."
  if (components.some((each) => path === `src/ui/${fileOf(each)}.tsx` || path === `src/ui/${fileOf(each)}.module.css`)) return undefined
  const planned = components.map((each) => `src/ui/${fileOf(each)}.tsx`).join(', ')
  return `New shared components are only those that the plan lists for this task${planned ? `: ${planned}` : ', and it lists none'}. Build this inside src/features/ instead.`
}

/** The list of components may only grow, and only by the planned ones. */
function indexProblems(before: string, after: string, components: string[]): string[] {
  const old = before.split('\n').filter((line) => line.trim() !== '')
  const lines = after.split('\n')
  const added = lines.flatMap((line, index) => {
    if (line.trim() === '' || old.includes(line)) return []
    const isPlanned = components.some((each) => new RegExp(`^export (?:type )?\\{ [^}]*\\} from '\\./${fileOf(each)}'$`).test(line)) && !/\bas\b/.test(line)
    return isPlanned ? [] : [`src/ui/index.ts:${index + 1} Add only lines such as export { ${components[0]} } from './${fileOf(components[0]!)}'. The new components of this task are ${components.join(', ')}.`]
  })
  const gone = old.filter((line) => !lines.includes(line)).map((line) => `src/ui/index.ts:1 This line is gone: ${line} Put it back as it was.`)
  return [...gone, ...added]
}

function sameNames(changed: string[], tree: Tree): string[] {
  const groups = Map.groupBy(tree.keys(), (path) => path.toLowerCase())
  return [...groups.values()].filter((paths) => paths.length > 1 && paths.some((path) => changed.includes(path)))
    .map((paths) => `${paths.join(' and ')} differ only in capital letters, and some computers keep only one of them. Remove one.`)
}
