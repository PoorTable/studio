import type { CheckRequest, CriterionResult, TaskEvidence } from '@studio/project'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import type { App } from '../app.ts'
import type { Fixed } from '../events.ts'
import { countHints } from '../hints.ts'
import { readPlain } from '../leftovers.ts'
import { clean } from '../packets.ts'
import type { Try } from '../policy.ts'
import { missingProof, provenCriteria, type Results } from '../proof.ts'
import { taskOf, unitOf, type TaskRecord } from '../record.ts'
import type { Files } from '../repository.ts'
import { requirementOf } from '../rules.ts'
import { LOCK_FILE } from '../workshop.ts'

const LARGEST_PICTURE = 5 * 1024 * 1024
const PICTURES = ['.png', '.jpg', '.jpeg', '.webp']
const LARGEST_RECORDING = 100 * 1024 * 1024
const RECORDINGS = ['.webm', '.mp4']

/** Finds out whether new tests fail for the right reason: because nothing is built yet. */
export async function confirmTests(app: App, id: string): Promise<void> {
  const task = taskOf(app.record, id)
  await inCheckCopy(app, task, task.tests!, 'tests', async (request) => {
    const startedAt = performance.now()
    const { ok, problems } = await app.options.blueprint.checks.confirmFailing(request, app.signal)
    app.signal.throwIfAborted()
    const ms = Math.round(performance.now() - startedAt)
    countHints(app, lastTry(app, 'tests', id)?.hints ?? [], ok)
    if (ok) app.append({ is: 'tests-confirmed', task: id, ms })
    else app.append({ is: 'tests-refused', task: id, ms, problems: inShort(problems, "The tests can't be used, and no reason was given.") })
  })
}

/** Runs every check on finished work. Only what passes them all becomes part of the project. */
export async function checkWork(app: App, id: string): Promise<void> {
  const { options: { blueprint }, repository } = app
  const own = taskOf(app.record, id)
  const { task } = own
  const problem = await packagesProblem(app, own.work!)
  if (problem) return app.append({ is: 'work-refused', task: id, checks: [], problems: inShort([problem], ''), ms: 0 })
  await inCheckCopy(app, own, own.work!, 'work', async (request, commit) => {
    const startedAt = performance.now()
    const results = await runChecks(app, request)
    const ms = Math.round(performance.now() - startedAt)
    const problems = missingProof(task, request.brief, blueprint.checks.names, results)
    const last = lastTry(app, 'build', id)!
    countHints(app, last.hints, problems.length === 0)
    if (problems.length > 0) return app.append({ is: 'work-refused', task: id, checks: results.checks, problems: inShort(problems, ''), ms })

    const { criteria, files } = await collectEvidence(app, id, request.evidence, provenCriteria(task, request.brief, results.criteria))
    const evidence: TaskEvidence = {
      task: id, title: task.title, module: task.module, criteria, checks: results.checks,
      builtBy: { model: last.model.model, agentModel: last.model.localModel, attempts: own.builds },
      costUsd: own.costUsd, hints: last.hints.map(({ title }) => title), finishedAt: app.now().toISOString(),
    }
    files.set(`studio/evidence/${id}/result.json`, Buffer.from(`${JSON.stringify(evidence, null, 2)}\n`))
    const work = await repository.write({ parent: commit, files, message: 'Evidence', name: `${id}/evidence` })
    const accepted = await repository.squash(work, request.base, `${id}: ${task.title}\n\nMakes these true: ${task.criteria.join(', ')}`)
    app.append({ is: 'task-done', task: id, evidence, commit: accepted, fixed: await whatFixedIt(app, own, commit, last), ms })
  })
}

/** Runs the checks on the user's own changes, with the part that was finished last. */
export async function checkChanges(app: App): Promise<void> {
  const { record, options: { blueprint } } = app
  const last = record.tasks.findLast(({ evidence }) => evidence !== null)!
  const startedAt = performance.now()
  await inCheckCopy(app, last, { base: record.commit!, commit: record.commit! }, 'work', async (request) => {
    const results = await runChecks(app, request)
    const problems = missingProof(last.task, request.brief, blueprint.checks.names, results)
    const ms = Math.round(performance.now() - startedAt)
    app.append({ is: 'adopted-checked', problems: inShort(problems, ''), ms })
    if (problems.length > 0) {
      const detail = `The project has changes of yours that don't pass the checks:\n${problems.slice(0, 5).join('\n')}\nFix them in ${app.folder}, then continue. Or continue without fixing them, and Studio's own parts may fail because of them.`
      app.append({ is: 'held', for: 'problem', unit: null, detail })
    }
  })
}

/** The project's own packages could be installed, so if those of the work can't, the work is wrong. */
async function packagesProblem({ repository, workshop, signal }: App, { base, commit }: { base: string; commit: string }): Promise<string | null> {
  const [before, after] = [await repository.tree(base), await repository.tree(commit)]
  if (before.get(LOCK_FILE)?.hash === after.get(LOCK_FILE)?.hash) return null
  try {
    await workshop.packagesFor(commit, signal)
    return null
  } catch (error) {
    signal.throwIfAborted()
    return `The packages of this part can't be installed: ${(error as Error).message}`
  }
}

async function runChecks(app: App, request: CheckRequest): Promise<Results> {
  const shown: Results['checks'] = []
  app.showChecks([])
  const results = await app.options.blueprint.checks.run(request, (result) => {
    shown.push(result)
    app.showChecks([...shown])
  }, app.signal)
  app.signal.throwIfAborted() // Whatever came out of a run that was cut short means nothing.
  return results
}

/** Makes a copy that no agent has had, with the draft as one commit on top of the project. */
async function inCheckCopy(app: App, { task }: TaskRecord, draft: { base: string; commit: string }, what: 'tests' | 'work', use: (request: CheckRequest, commit: string) => Promise<void>): Promise<void> {
  const { record, repository, workshop, signal } = app
  const base = record.commit!
  const commit = await repository.onto(base, draft, `${task.id}/${what}`)
  if (!commit) return app.append({ is: 'dropped', task: task.id, what })
  const copy = await workshop.copy('check', commit, { history: 2, packages: commit, signal })
  const evidence = await workshop.fresh('evidence')
  try {
    signal.throwIfAborted() // Checks that start after a stop would never hear of it.
    await use({ copy, base, task, plan: record.plan!, brief: record.brief!, evidence, finished: finishedBefore(app, task.id) }, commit)
  } finally {
    await workshop.remove(copy)
    await workshop.remove(evidence)
  }
}

/** Earlier parts that have to look the same: not those from before another look, and not the one that this part changes. */
function finishedBefore({ record }: App, id: string): string[] {
  const own = new Set(taskOf(record, id).task.criteria.map(requirementOf))
  return record.tasks
    .filter(({ task, evidence, look }) => evidence !== null && task.id !== id && look === record.looks && !task.criteria.some((each) => own.has(requirementOf(each))))
    .map(({ task }) => task.id)
}

/** Generated code ran while these files were written, so they are read as carefully as an agent's. */
async function collectEvidence(app: App, id: string, folder: string, criteria: CriterionResult[]): Promise<{ criteria: CriterionResult[]; files: Files }> {
  const files: Files = new Map()
  const kept: CriterionResult[] = []
  for (const criterion of criteria) {
    const screenshots = []
    for (const screenshot of criterion.screenshots) {
      const { bytes } = isKind(screenshot.file, PICTURES) ? await readPlain(folder, screenshot.file, LARGEST_PICTURE) : {}
      if (!bytes) continue
      files.set(`studio/evidence/${id}/${screenshot.file}`, bytes)
      screenshots.push(screenshot)
    }
    kept.push({ ...criterion, screenshots, recording: await keepRecording(app, id, folder, criterion.recording) })
  }
  return { criteria: kept, files }
}

/** Recordings are too large for Git. They stay next to the rest of the evidence on this computer. */
async function keepRecording(app: App, id: string, folder: string, file: string | null): Promise<string | null> {
  if (!file || !isKind(file, RECORDINGS)) return null
  const { problem } = await readPlain(folder, file, LARGEST_RECORDING)
  if (problem) return null
  const target = join(app.folder, 'studio/evidence', id, file)
  await mkdir(dirname(target), { recursive: true })
  await copyFile(join(folder, file), target)
  return file
}

/** An ordinary relative path to a file of this kind. */
function isKind(file: string, kinds: string[]): boolean {
  return /^[\w-][\w. -]*(\/[\w-][\w. -]*)*$/.test(file) && kinds.includes(extname(file).toLowerCase())
}

/** There is something to learn only if the checks refused earlier work and the work itself changed since. */
async function whatFixedIt({ repository }: App, { refused, work }: TaskRecord, passed: string, last: Try): Promise<Fixed | null> {
  if (!refused || !work) return null
  const failed = await repository.onto(await repository.parentOf(passed), { base: await repository.parentOf(refused.commit), commit: refused.commit }, 'compared')
  if (!failed || (await repository.difference(failed, passed)) === '') return null
  return { failed, passed, problems: refused.problems, check: refused.check, model: last.model }
}

function lastTry({ record }: App, job: 'tests' | 'build', task: string): Try | undefined {
  return record.tries[unitOf(job, task)]?.findLast(({ outcome }) => outcome === 'ok')
}

const MOST_PROBLEMS = 40
const LONGEST_PROBLEM = 2000

/** The exact words, cut only where a tool printed far too much. */
function inShort(problems: string[], otherwise: string): string[] {
  if (problems.length === 0) return otherwise ? [otherwise] : []
  const kept = problems.slice(0, MOST_PROBLEMS).map((problem) => {
    const text = clean(problem)
    return text.length > LONGEST_PROBLEM ? `${text.slice(0, LONGEST_PROBLEM)}… (cut)` : text
  })
  return problems.length > MOST_PROBLEMS ? [...kept, `And ${problems.length - MOST_PROBLEMS} more.`] : kept
}
