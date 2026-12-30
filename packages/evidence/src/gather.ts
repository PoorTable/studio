// Reads the project and judges what is proven. The pages only show what is decided here.
import { open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Brief, FormatError, parseAs, Plan, proofOfRequirement, TaskEvidence, type CriterionResult } from '@studio/project'
import { changedSince, savedIn, type Saved } from './commit.ts'
import { lookAt, textOf } from './files.ts'

/** From good to bad. The shared rule gives all but `missing`, which is for what only the disk or Git can show. */
export const STATUSES = ['passed', 'works-already', 'by-hand', 'missing', 'not-tested', 'failed'] as const
export type Status = (typeof STATUSES)[number]

export const worst = (all: Status[]): Status => STATUSES[Math.max(0, ...all.map((each) => STATUSES.indexOf(each)))]!

/** One thing that stands between the app and "all passed". */
export interface Gap {
  status: Exclude<Status, 'passed'>
  subject: string
  words: string
  why: string
  requirements: string[]
  task: string | null
}

export interface FileRef {
  file: string
  /** Null when the file is there and may be shown. */
  problem: string | null
  /** Not being there is expected, as for recordings on another computer. */
  absent: boolean
}

export interface Proof extends CriterionResult {
  shots: (CriterionResult['screenshots'][number] & FileRef)[]
  video: FileRef | null
}

export interface Task {
  id: string
  title: string
  module: string
  criteria: string[]
  /** False when the task's folder can't safely hold a page. */
  page: boolean
  /** Only the results of planned tasks prove anything. */
  planned: boolean
  evidence: TaskEvidence | null
  proofs: Proof[]
  /** Why there is no evidence. */
  problem: string | null
  /** There is none because nothing is built yet, not because proof got lost. */
  unbuilt: boolean
  saved: Saved | null
}

export interface Criterion {
  id: string
  text: string
  status: Status
  why: string[]
  tasks: string[]
}

export interface Requirement {
  id: string
  title: string
  text: string
  status: Status
  criteria: Criterion[]
}

export interface Report {
  name: string
  summary: string
  status: Status
  requirements: Requirement[]
  tasks: Task[]
  gaps: Gap[]
  /** The commit of the newest result, which the proof is for. */
  commit: string | null
  /** Files outside `studio/` that differ from that commit. Null when that can't be told. */
  changed: string[] | null
}

async function load<T>(parse: (text: string) => T, project: string, path: string): Promise<{ value: T | null; problem: string | null }> {
  const read = await textOf(project, path)
  if ('problem' in read) return { value: null, problem: read.problem }
  try {
    return { value: parse(read.text), problem: null }
  } catch (error) {
    const detail = error instanceof FormatError ? error.problems[0]!.slice(0, 300) : 'It has an unexpected form.'
    return { value: null, problem: `${path} can't be read: ${detail}` }
  }
}

const EXTENSIONS = { image: /\.(png|jpe?g|webp)$/i, video: /\.(webm|mp4)$/i }
const LARGEST_PICTURE = 20 * 1024 * 1024

/** The first bytes of PNG, JPEG and WebP files. */
const isPicture = (content: Buffer) => {
  const start = content.subarray(0, 12).toString('latin1')
  return start.startsWith('\x89PNG\r\n\x1a\n') || start.startsWith('\xff\xd8\xff') || (start.startsWith('RIFF') && start.endsWith('WEBP'))
}

/** A path from a result file, which must stay in the task's folder. */
async function fileIn(project: string, folder: string, file: string, kind: keyof typeof EXTENSIONS): Promise<FileRef> {
  const refused = (problem: string, absent = false) => ({ file, problem, absent })
  const parts = file.split('/')
  // Half of a character pair would name one file on the disk and another in the page.
  if (!file.isWellFormed() || /[\\\0]/.test(file) || parts.some((part) => part === '' || part === '.' || part === '..')) {
    return refused(`${file} is refused: it isn't a path inside the task's evidence folder.`)
  }
  if (!EXTENSIONS[kind].test(file)) return refused(`${file} is refused: it isn't ${kind === 'image' ? 'an image' : 'a video'} file.`)
  const { found } = await lookAt(project, `${folder}/${file}`)
  if (found === 'nothing') return refused(`${file} is missing.`, true)
  if (found === 'link') return refused(`${file} is refused: it is a link or lies behind one.`)
  if (found !== 'file') return refused(`${file} is refused: it isn't a file.`)
  return { file, problem: null, absent: false }
}

/** A screenshot counts only if it is a picture, and the one that was committed with the result. */
async function screenshotIn(project: string, folder: string, file: string, saved: Saved): Promise<FileRef> {
  const found = await fileIn(project, folder, file, 'image')
  if (found.problem) return found
  const refused = (problem: string) => ({ ...found, problem })
  const handle = await open(join(project, folder, file))
  try {
    if ((await handle.stat()).size > LARGEST_PICTURE) return refused(`${file} is refused: it is too large.`)
    const content = await handle.readFile()
    if (!isPicture(content)) return refused(`${file} is refused: it isn't a PNG, JPEG or WebP picture.`)
    if (!saved.holds(`${folder}/${file}`, content)) return refused(`${file} isn't the file that was saved in Git with the result.`)
    return found
  } finally {
    await handle.close()
  }
}

const number = (id: string) => Number(id.replace(/\D/g, ''))
const byNumber = (a: string, b: string) => number(a) - number(b) || (a < b ? -1 : a > b ? 1 : 0)
const requirementOf = (criterion: string) => criterion.split('.')[0]!

export async function gather(project: string): Promise<Report> {
  const gaps: Gap[] = []
  const gap = (status: Gap['status'], subject: string, why: string, more: Partial<Gap> = {}) => {
    gaps.push({ status, subject, why, words: '', requirements: [], task: null, ...more })
  }
  const brief = await load((text) => parseAs(Brief, text), project, 'studio/brief.yaml')
  const plan = await load((text) => parseAs(Plan, text), project, 'studio/plan.yaml')
  const entries = await readdir(join(project, 'studio/evidence'), { withFileTypes: true })
  const folders = entries.filter((each) => /^T\d+$/.test(each.name) && (each.isDirectory() || each.isSymbolicLink())).map((each) => each.name)
  const ids = [...new Set([...(plan.value?.tasks.map((task) => task.id) ?? []), ...folders])].sort(byNumber)
  if (brief.problem) gap('missing', 'Brief', brief.problem)
  if (plan.problem) gap('missing', 'Plan', plan.problem)
  for (const each of entries) {
    if (!each.isDirectory() || /^T\d+$/.test(each.name)) continue
    if ((await lookAt(project, `studio/evidence/${each.name}/result.json`)).found !== 'nothing') {
      gap('missing', each.name, "This folder has a result, but its name is no task's, so it isn't used.")
    }
  }

  const tasks: Task[] = []
  for (const id of ids) {
    const folder = `studio/evidence/${id}`
    const planned = plan.value?.tasks.find((task) => task.id === id)
    const { found } = await lookAt(project, folder)
    let { value: evidence, problem } = found === 'link'
      ? { value: null, problem: `${folder} is a link, so nothing in it is used.` }
      : await load((text) => parseAs(TaskEvidence, text), project, `${folder}/result.json`)
    // No result at all is a task that isn't done. Anything else is proof that got lost.
    const unbuilt = found === 'nothing' || (found === 'folder' && (await lookAt(project, `${folder}/result.json`)).found === 'nothing')
    if (evidence && evidence.task !== id) {
      problem = `${folder}/result.json is about another task: ${evidence.task}.`
      evidence = null
    }
    const criteria = [...new Set([...(planned?.criteria ?? []), ...(evidence?.criteria.map((each) => each.id) ?? [])])]
    const task: Task = {
      id,
      title: evidence?.title ?? planned?.title ?? id,
      module: evidence?.module ?? planned?.module ?? '',
      criteria,
      page: found === 'folder' || found === 'nothing',
      planned: planned !== undefined,
      evidence,
      proofs: [],
      problem: unbuilt ? `${id} has no result yet.` : problem,
      unbuilt,
      saved: null,
    }
    tasks.push(task)
    if (!task.planned && !unbuilt) gap('missing', id, plan.value ? "It isn't in the plan, so its result proves nothing." : "Without a plan, nothing says that this result belongs to the app.", { task: id })
    if (!evidence) {
      gap(unbuilt ? 'not-tested' : 'missing', id, unbuilt ? 'It has no result yet.' : task.problem!, { task: id })
      continue
    }

    task.saved = await savedIn(project, folder)
    if (task.saved.problem) gap('missing', id, task.saved.problem, { task: id })

    for (const criterion of evidence.criteria) {
      const shots = []
      for (const shot of criterion.screenshots) shots.push({ ...shot, ...(await screenshotIn(project, folder, shot.file, task.saved)) })
      // Recordings stay outside Git and never count. What is wrong with one is only said beside it.
      const video = criterion.recording === null ? null : await fileIn(project, folder, criterion.recording, 'video')
      task.proofs.push({ ...criterion, shots, video })
      if (!task.planned) continue
      for (const shot of shots) {
        if (shot.problem) gap('missing', criterion.id, shot.problem, { task: id, requirements: [requirementOf(criterion.id)] })
      }
    }
  }

  // What the shared rule gets to see: the results of planned tasks, with the screenshots that count.
  const results = tasks.filter((task) => task.planned && task.evidence).map((task): TaskEvidence => ({
    ...task.evidence!,
    criteria: task.proofs.map(({ shots, video: _, ...criterion }) => ({ ...criterion, screenshots: shots.filter((shot) => !shot.problem) })),
  }))

  const asked = brief.value?.requirements ?? []
  // Without a brief, the ids are all that is left to show.
  const unread = brief.value ? [] : [...new Set(tasks.flatMap((task) => task.criteria))]
  const shownIds = [...new Set([...asked.map((each) => each.id), ...unread.map(requirementOf)])].sort(byNumber)
  const requirements = shownIds.map((id): Requirement => {
    const requirement = asked.find((each) => each.id === id)
    const proof = requirement && proofOfRequirement(requirement, results)
    const shared = proof?.criteria ?? unread.filter((each) => requirementOf(each) === id)
      .map((each) => ({ id: each, text: '', outcome: 'missing' as const, why: "The brief can't be read, so nothing says what was asked.", evidence: null }))

    const own = shared.map((each): Criterion => {
      const covering = tasks.filter((task) => task.criteria.includes(each.id))
      const found: { status: Status; why: string; task: string | null }[] = []
      if (each.why) found.push({ status: each.outcome, why: each.why, task: each.evidence?.task ?? covering.find((task) => task.page)?.id ?? null })
      // A person's judgement is of what was built, so something has to be built as it's written now.
      if (each.outcome === 'by-hand' && each.evidence?.words?.[each.id] !== each.text) {
        found.push({ status: 'not-tested', why: "Nothing was built for it as it's written now.", task: null })
      }
      for (const one of found) gap(one.status as Gap['status'], each.id, one.why, { words: each.text, requirements: [id], task: one.task })
      // A result that can't be read may be the newest one, and one that isn't committed proves nothing.
      for (const task of covering.filter((task) => (!task.evidence && !task.unbuilt) || task.saved?.problem)) {
        found.push({ status: 'missing', why: `The proof from ${task.id} can't be relied on.`, task: task.id })
      }
      return { id: each.id, text: each.text, status: worst(found.map((one) => one.status)), why: found.map((one) => one.why), tasks: covering.map((task) => task.id) }
    }).sort((a, b) => number(a.id.split('.')[1] ?? '') - number(b.id.split('.')[1] ?? ''))

    // What the rule says about the requirement as a whole, such as a missing screenshot.
    for (const why of proof?.why ?? []) {
      if (!proof!.criteria.some((each) => each.why === why)) gap('not-tested', id, why, { words: requirement!.title, requirements: [id] })
    }
    const status = worst([
      proof?.outcome ?? 'missing',
      ...own.map((each) => each.status),
      ...gaps.filter((each) => each.requirements.includes(id)).map((each) => each.status),
    ])
    return { id, title: requirement?.title ?? '', text: requirement?.text ?? '', status, criteria: own }
  })

  if (requirements.length === 0) gap('missing', 'Requirements', "There are none to show yet: no brief, plan or result names one.")

  // The checks look at the whole project, so the newest result is the last word on the state they saw.
  const newest = tasks.filter((task) => task.planned && task.saved?.commit)
    .sort((a, b) => Date.parse(a.evidence!.finishedAt) - Date.parse(b.evidence!.finishedAt)).at(-1)
  const commit = newest?.saved!.commit ?? null
  const changed = commit ? await changedSince(project, commit) : null
  if (commit && changed === null) gap('missing', 'Project', "Git couldn't tell whether the files have changed since the proof.")
  if (changed?.length) {
    const named = changed.slice(0, 5).join(', ')
    const more = changed.length > 5 ? ` and ${changed.length - 5} more` : ''
    gap('missing', 'Project', `Files have changed since commit ${commit!.slice(0, 12)}: ${named}${more}. The proof is for an earlier state.`)
  }

  return {
    name: brief.value?.name ?? 'Your app',
    summary: brief.value?.summary ?? '',
    status: worst(gaps.map((each) => each.status)),
    requirements,
    tasks,
    gaps,
    commit,
    changed,
  }
}
