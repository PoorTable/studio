// Reads the project and judges what is proven. The pages only show what is decided here.
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Brief, CHECKS, FormatError, parseAs, Plan, TaskEvidence, type CriterionResult } from '@studio/project'
import { savedIn, type Saved } from './commit.ts'
import { lookAt, textOf } from './files.ts'

/** From good to bad. Only `passed` is ever shown as good. */
export const STATUSES = ['passed', 'missing', 'not-tested', 'failed'] as const
export type Status = (typeof STATUSES)[number]
export const WIDTHS = [390, 1280]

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

/** A path from a result file, which must stay in the task's folder. */
async function fileIn(project: string, folder: string, file: string, kind: keyof typeof EXTENSIONS): Promise<FileRef> {
  const refused = (problem: string, absent = false) => ({ file, problem, absent })
  const parts = file.split('/')
  if (/[\\\0]/.test(file) || parts.some((part) => part === '' || part === '.' || part === '..')) {
    return refused(`${file} is refused: it isn't a path inside the task's evidence folder.`)
  }
  if (!EXTENSIONS[kind].test(file)) return refused(`${file} is refused: it isn't ${kind === 'image' ? 'an image' : 'a video'} file.`)
  const { found } = await lookAt(project, `${folder}/${file}`)
  if (found === 'nothing') return refused(`${file} is missing.`, true)
  if (found === 'link') return refused(`${file} is refused: it is a link or lies behind one.`)
  if (found !== 'file') return refused(`${file} is refused: it isn't a file.`)
  return { file, problem: null, absent: false }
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
      evidence,
      proofs: [],
      problem: unbuilt ? `${id} has no result yet.` : problem,
      unbuilt,
      saved: null,
    }
    tasks.push(task)
    const about = { task: id, requirements: [...new Set(criteria.map(requirementOf))] }
    if (!evidence) {
      gap(unbuilt ? 'not-tested' : 'missing', id, unbuilt ? 'It has no result yet.' : task.problem!, about)
      continue
    }

    task.saved = await savedIn(project, `${folder}/result.json`)
    if (task.saved.problem) gap('missing', id, task.saved.problem, about)

    for (const check of CHECKS) {
      const results = evidence.checks.filter((each) => each.check === check)
      if (results.some((each) => each.outcome === 'failed')) gap('failed', id, `The ${check} check failed.`, about)
      else if (results.length === 0 || results.some((each) => each.outcome === 'not-run')) gap('not-tested', id, `The ${check} check didn't run.`, about)
    }

    for (const criterion of evidence.criteria) {
      const shots = []
      for (const shot of criterion.screenshots) shots.push({ ...shot, ...(await fileIn(project, folder, shot.file, 'image')) })
      const video = criterion.recording === null ? null : await fileIn(project, folder, criterion.recording, 'video')
      task.proofs.push({ ...criterion, shots, video })
      const where = { task: id, requirements: [requirementOf(criterion.id)] }
      for (const file of [...shots, ...(video && !video.absent ? [video] : [])]) {
        if (file.problem) gap('missing', criterion.id, file.problem, where)
      }
    }

    // Screenshots may hang on any criterion of a requirement, so widths are counted for the requirement.
    for (const requirement of new Set(task.proofs.filter((each) => each.outcome === 'passed').map((each) => requirementOf(each.id)))) {
      const shown = task.proofs.filter((each) => requirementOf(each.id) === requirement).flatMap((each) => each.shots)
      for (const width of WIDTHS) {
        if (!shown.some((shot) => shot.width === width && !shot.problem)) {
          gap('missing', requirement, `There is no screenshot at ${width} px from ${id}.`, { task: id, requirements: [requirement] })
        }
      }
    }
  }

  const words = new Map(brief.value?.requirements.flatMap((each) => each.criteria.map((criterion) => [criterion.id, criterion] as const)))
  const all = [...new Set([...words.keys(), ...tasks.flatMap((task) => task.criteria)])]
  const criteria = all.map((id): Criterion => {
    const asked = words.get(id)
    const covering = tasks.filter((task) => task.criteria.includes(id))
    const found: { status: Gap['status']; why: string; task: string | null }[] = []
    const add = (status: Gap['status'], why: string, task: string | null = null) => found.push({ status, why, task })
    if (brief.value && !asked) add('missing', "It isn't in the brief.")
    if (asked?.test === 'by-hand') add('not-tested', 'Checked by hand: no machine can test it.')
    else if (covering.length === 0) add('not-tested', 'No task covers it.')
    else {
      for (const task of covering) {
        const proofs = task.proofs.filter((each) => each.id === id)
        if (!task.evidence) add(task.unbuilt ? 'not-tested' : 'missing', task.problem!, task.id)
        else if (proofs.length === 0) add('not-tested', `The result of ${task.id} says nothing about it.`, task.id)
        else if (proofs.some((each) => each.outcome === 'failed')) add('failed', 'Its tests failed.', task.id)
        else if (proofs.some((each) => each.tests.length === 0)) add('not-tested', 'No test covers it.', task.id)
        else if (proofs.some((each) => each.outcome === 'not-tested')) add('not-tested', "The tests didn't check it.", task.id)
      }
    }
    for (const each of found) gap(each.status, id, each.why, { words: asked?.text ?? '', requirements: [requirementOf(id)], task: each.task })
    return { id, text: asked?.text ?? '', status: worst(found.map((each) => each.status)), why: found.map((each) => each.why), tasks: covering.map((task) => task.id) }
  })

  const requirements = [...new Set(criteria.map((each) => requirementOf(each.id)))].sort(byNumber).map((id): Requirement => {
    const asked = brief.value?.requirements.find((each) => each.id === id)
    const own = criteria.filter((each) => requirementOf(each.id) === id).sort((a, b) => number(a.id.split('.')[1] ?? '') - number(b.id.split('.')[1] ?? ''))
    const status = worst([...own.map((each) => each.status), ...gaps.filter((each) => each.requirements.includes(id)).map((each) => each.status)])
    return { id, title: asked?.title ?? '', text: asked?.text ?? '', status, criteria: own }
  })

  if (requirements.length === 0) gap('missing', 'Requirements', "There are none to show yet: no brief, plan or result names one.")

  return {
    name: brief.value?.name ?? 'Your app',
    summary: brief.value?.summary ?? '',
    status: worst(gaps.map((each) => each.status)),
    requirements,
    tasks,
    gaps,
  }
}
