import { Brief, isNeverFailed, parseAs, Plan, TaskEvidence, type Blueprint, type CheckResult, type Task } from '@studio/project'
import { constants, existsSync } from 'node:fs'
import { cp, mkdir, readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { checkPlace } from './check-places.ts'
import { readResult } from './leftovers.ts'
import { unproven } from './proof.ts'
import { openRepository, type Repository } from './repository.ts'
import { LOCK_FILE } from './workshop.ts'

export interface ProjectChecks {
  name: string | null
  /** Every check passed, and together they show everything that the brief asks for. */
  passed: boolean
  /** Without those that compare a change with what was there before. */
  checks: CheckResult[]
  /** What these checks don't show, also when all of them passed. */
  open: string[]
  /** Criteria whose parts aren't built yet, so nothing was expected of them. */
  unbuilt: string[]
  /** Criteria whose tests nobody has seen failing, because the user said that they work already. */
  neverFailed: string[]
  /** Criteria that only a person can judge. */
  byHand: string[]
}

export interface CheckProject {
  /** The project. It's only read. */
  folder: string
  /** Studio's own folder. */
  home: string
  blueprint: Blueprint
  onResult?(result: CheckResult): void
  signal?: AbortSignal
}

/** The scope and the appearance are about one change. A project as a whole has none. */
const isAboutAChange = ({ check }: CheckResult) => check === 'scope' || check === 'appearance'

/** Runs the checks on a project as it lies in its folder now, saved in Git or not. Without any agent. */
export async function checkProject({ folder: given, home, blueprint, onResult, signal }: CheckProject): Promise<ProjectChecks> {
  const folder = await realpath(given)
  const head = existsSync(join(folder, '.git')) && existsSync(join(folder, 'studio/brief.yaml')) ? await openRepository(folder).head() : null
  if (!head) throw new Error(`${folder} isn't an app that Studio made. Go to the folder of one, then try again.`)
  await mkdir(home, { recursive: true, mode: 0o700 })
  // Not in the temp folder, where previews keep a processor busy.
  const { folder: place, remove } = await checkPlace(join(await realpath(home), 'check'))
  try {
    const [copy, evidence] = [join(place, 'copy'), join(place, 'evidence')]
    await Promise.all([copy, evidence].map((path) => mkdir(path, { recursive: true, mode: 0o700 })))
    const repository = openRepository(copy)
    await (signal ? openRepository(folder).until(signal) : openRepository(folder)).copyTo(copy, head, { history: 1 })
    const { files, problems } = await readResult(repository, head, folder, join(place, 'rules'))
    if (problems.length > 0) throw new Error(`Some files here can't be checked:\n${problems.join('\n')}`)
    if (files.size > 0) await repository.moveTo(await repository.write({ parent: head, files, message: 'As it is now', name: 'now' }), head)
    const commit = (await repository.head())!
    await equip(repository, commit, folder, blueprint, signal)
    signal?.throwIfAborted()

    const [brief, plan] = [await read(repository, commit, 'studio/brief.yaml', Brief), await read(repository, commit, 'studio/plan.yaml', Plan)]
    if (!brief) throw new Error('studio/brief.yaml is missing, so nothing says what this app should do.')
    const saved = await savedResults(repository, commit)
    const built = new Set(saved.flatMap(({ criteria }) => criteria.map(({ id }) => id)))
    const all = brief.requirements.flatMap(({ criteria }) => criteria)
    const task: Task = {
      id: 'T0', title: 'Everything that is built', module: 'everything', details: '', files: [], names: [], dependsOn: [], packages: [], components: [],
      criteria: all.map(({ id }) => id).filter((id) => built.has(id)),
    }
    const { checks, criteria } = await blueprint.checks.run({ copy, base: commit, task, plan: plan ?? { tasks: [] }, brief, evidence, finished: [], tested: [] }, (result) => {
      if (!isAboutAChange(result)) onResult?.(result)
    }, signal)
    signal?.throwIfAborted()
    // As if each part had been tested just now, with the words that its tests were written for.
    const now = saved.map((each) => ({ evidence: { ...each, checks, criteria: each.criteria.map((old) => criteria.find(({ id }) => id === old.id) ?? old) } }))
    const missing = plan?.tasks.filter(({ id }) => !saved.some(({ task }) => task === id)).map(({ id, title }) => `${id}: “${title}” isn't built yet.`)
    const open = [...(missing ?? ['studio/plan.yaml is missing, so nothing says which parts this app has.']), ...unproven(brief.requirements, now)]
    return {
      name: brief.name, passed: open.length === 0 && checks.every(({ outcome }) => outcome === 'passed'), open,
      checks: checks.filter((each) => !isAboutAChange(each)), unbuilt: all.map(({ id }) => id).filter((id) => !built.has(id)),
      neverFailed: all.filter(({ id, test }) => test === 'browser' && isNeverFailed(id, saved)).map(({ id }) => id),
      byHand: all.filter(({ id, test }) => test === 'by-hand' && built.has(id)).map(({ id }) => id),
    }
  } finally {
    await remove()
  }
}

/** The results of all parts, also of those from before the last change. */
async function savedResults(repository: Repository, commit: string): Promise<TaskEvidence[]> {
  const paths = [...(await repository.tree(commit)).keys()].filter((path) => /^studio\/evidence\/[^/]+\/result\.json$/.test(path))
  return (await Promise.all(paths.map((path) => read(repository, commit, path, TaskEvidence)))).filter((each) => each !== null)
}

/** The packages that the lock file lists: those that Studio put into the project, or newly installed ones. */
async function equip(repository: Repository, commit: string, folder: string, blueprint: Blueprint, signal?: AbortSignal): Promise<void> {
  const [from, marker] = [join(folder, 'node_modules'), join(folder, '.studio/packages')]
  const installed = await readFile(marker, 'utf8').catch(() => null)
  if (installed === null || installed !== (await repository.tree(commit)).get(LOCK_FILE)?.hash || !existsSync(from)) return blueprint.install(repository.folder, signal)
  await cp(from, join(repository.folder, 'node_modules'), { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true })
}

async function read<T extends typeof Brief | typeof Plan | typeof TaskEvidence>(repository: Repository, commit: string, path: string, schema: T): Promise<ReturnType<T['parse']> | null> {
  const bytes = await repository.read(commit, path)
  try {
    return bytes && parseAs(schema, bytes.toString('utf8')) as ReturnType<T['parse']>
  } catch (error) {
    throw new Error(`${path} can't be read: ${(error as Error).message}`)
  }
}
