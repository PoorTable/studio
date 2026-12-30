import { isNeverFailed, type CheckRequest } from '@studio/project'
import type { App } from '../app.ts'
import type { Fixed } from '../events.ts'
import { countHints } from '../hints.ts'
import { inShort } from '../packets.ts'
import type { Try } from '../policy.ts'
import type { Results } from '../proof.ts'
import { taskOf, unitOf, type TaskRecord } from '../record.ts'
import { requirementOf, wordsOf } from '../rules.ts'
import { LOCK_FILE } from '../workshop.ts'
import { keepRecordings, prove } from './evidence.ts'

/** Finds out whether new tests fail for the right reason: because nothing is built yet. */
export async function confirmTests(app: App, id: string): Promise<void> {
  const task = taskOf(app.record, id)
  await inCheckCopy(app, task, task.tests!, 'tests', async (request) => {
    const startedAt = performance.now()
    const { ok, problems, passing } = await app.options.blueprint.checks.confirmFailing(request, app.signal)
    app.signal.throwIfAborted()
    const ms = Math.round(performance.now() - startedAt)
    countHints(app, lastTry(app, 'tests', id)?.hints ?? [], ok)
    if (ok) app.append({ is: 'tests-confirmed', task: id, ms })
    else app.append({ is: 'tests-refused', task: id, ms, problems: inShort(problems, "The tests can't be used, and no reason was given."), ...(passing?.length && { passing }) })
  })
}

/** Runs every check on finished work. Only what passes them all becomes part of the project. */
export async function checkWork(app: App, id: string): Promise<void> {
  const { repository } = app
  const own = taskOf(app.record, id)
  const { task } = own
  const problem = await packagesProblem(app, own.work!)
  if (problem) return app.append({ is: 'work-refused', task: id, checks: [], problems: inShort([problem]), ms: 0 })
  await inCheckCopy(app, own, own.work!, 'work', async (given, commit) => {
    const startedAt = performance.now()
    const { brief } = given
    const last = lastTry(app, 'build', id) // None when the user said that it works already.
    const model = last?.model ?? own.model!
    const hints = last?.hints ?? []
    const neverFailed = [...own.neverFailed, ...own.retests.filter((each) => isNeverFailed(each, app.record.tasks.flatMap(({ evidence }) => evidence ?? [])))]
    const request = { ...given, task: { ...task, criteria: [...task.criteria, ...own.retests] } }
    const { checks, problems, proven } = await prove(app, request, await runChecks(app, request), {
      task: id, title: task.title, module: task.module,
      builtBy: { model: model.model, agentModel: model.localModel, attempts: own.builds }, costUsd: own.costUsd,
      hints: hints.filter(({ mayLeave }) => mayLeave).map(({ title }) => title), // Committed, so a cloud model may read them later.
      words: { ...wordsOf(brief, own.retests), ...(own.tests?.words ?? wordsOf(brief, task.criteria)) },
      ...(neverFailed.length > 0 && { neverFailed }),
    })
    const ms = Math.round(performance.now() - startedAt)
    countHints(app, hints, proven !== null)
    if (!proven) return app.append({ is: 'work-refused', task: id, checks, problems: inShort(problems), ms })

    await keepRecordings(app, id, request.evidence, proven)
    const work = await repository.write({ parent: commit, files: proven.files, message: 'Evidence', name: `${id}/evidence` })
    const accepted = await repository.squash(work, request.base, `${id}: ${task.title}\n\nMakes these true: ${task.criteria.join(', ')}`, `${id}/accepted`)
    app.append({ is: 'task-done', task: id, evidence: proven.evidence, commit: accepted, fixed: await whatFixedIt(app, own, commit, last), ms })
  })
}

/**
 * Runs the checks on the user's own changes, with the part that was finished last. A pass gives that part a
 * newer result, because the old one is about a project without these changes.
 */
export async function checkChanges(app: App): Promise<void> {
  const { record, repository } = app
  const base = record.commit!
  const own = record.tasks.findLast(({ evidence }) => evidence !== null)!
  const { criteria: tested, checks: _, finishedAt: __, ...about } = own.evidence!
  const id = own.task.id
  await inCheckCopy(app, own, { base, commit: base }, 'work', async (given) => {
    const startedAt = performance.now()
    const wanted = new Set(given.brief.requirements.flatMap(({ criteria }) => criteria.map((each) => each.id)))
    const request = { ...given, task: { ...own.task, criteria: [...new Set([...tested.map((each) => each.id), ...own.retests])].filter((each) => wanted.has(each)) } }
    const words = { ...about.words, ...wordsOf(given.brief, own.retests) }
    const { problems, proven } = await prove(app, request, await runChecks(app, request), { ...about, words })
    const ms = Math.round(performance.now() - startedAt)
    if (!proven) {
      const isMore = record.tasks.some(({ evidence }) => evidence === null)
      const detail = `The project has changes of yours that don't pass the checks:\n${inShort(problems).slice(0, 5).join('\n')}\nFix them in ${app.folder}, then continue.${isMore ? " You can also continue without fixing them for now, but Studio's own parts may fail because of them." : ''}`
      return app.append({ is: 'adopted-checked', evidence: null, commit: null, ms }, { is: 'held', for: 'problem', unit: null, detail })
    }
    await keepRecordings(app, id, request.evidence, proven)
    const files = new Map(proven.files)
    for (const path of (await repository.tree(base)).keys()) {
      if (path.startsWith(`studio/evidence/${id}/`) && !path.endsWith('.html') && !files.has(path)) files.set(path, null)
    }
    const commit = await repository.write({ parent: base, files, message: 'Check changes made by hand', name: 'adopted' })
    app.append({ is: 'adopted-checked', evidence: proven.evidence, commit, ms })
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
    await use({ copy, base, task, plan: record.plan!, brief: record.brief!, evidence, finished: finishedBefore(app, task.id), tested: stillTested(app) }, commit)
  } finally {
    await workshop.remove(copy)
    await workshop.remove(evidence)
  }
}

/**
 * Earlier parts that have to look the same: not those from before another look, not the one that this part
 * changes, and none whose criteria are gone, read differently, or were shown again by a later part.
 */
function finishedBefore({ record }: App, id: string): string[] {
  const own = new Set(taskOf(record, id).task.criteria.map(requirementOf))
  const now = wordsOf(record.brief!, record.brief!.requirements.flatMap(({ criteria }) => criteria.map((each) => each.id)))
  const done = record.tasks.flatMap(({ evidence, look }) => (evidence ? [{ ...evidence, look }] : []))
  const isCurrent = ({ criteria, words, finishedAt }: (typeof done)[number]) => criteria.every(({ id: each }) => !own.has(requirementOf(each))
    && words?.[each] === now[each]
    && !done.some((other) => Date.parse(other.finishedAt) > Date.parse(finishedAt) && other.criteria.some((later) => later.id === each)))
  return done.filter((each) => each.task !== id && each.look === record.looks && isCurrent(each)).map(({ task }) => task)
}

/**
 * Finished criteria that a machine tested as they're written now. Someone may have deleted a test since.
 * Not those that get new tests in a part that is still open: Studio itself took the old ones out.
 */
function stillTested({ record }: App): string[] {
  const open = new Set(record.tasks.flatMap(({ task, evidence }) => (evidence ? [] : task.criteria)))
  const done = record.tasks.flatMap(({ evidence }) => (evidence?.words ? [evidence.words] : []))
  return record.brief!.requirements.flatMap((requirement) => requirement.criteria
    .filter(({ id, text, test }) => test === 'browser' && !open.has(id) && done.some((words) => words[id] === text && words[requirement.id] === requirement.text))
    .map(({ id }) => id))
}

/** There is something to learn only if the checks refused earlier work and the work itself changed since. */
async function whatFixedIt({ repository }: App, { refused, work, tests }: TaskRecord, passed: string, last: Try | undefined): Promise<Fixed | null> {
  if (!refused || !work || !last || refused.commit === tests?.commit) return null // Tests alone are nobody's failed work.
  const failed = await repository.onto(await repository.parentOf(passed), { base: await repository.parentOf(refused.commit), commit: refused.commit }, 'compared')
  if (!failed || (await repository.difference(failed, passed)) === '') return null
  return { failed, passed, problems: refused.problems, check: refused.check, model: last.model }
}

function lastTry({ record }: App, job: 'tests' | 'build', task: string): Try | undefined {
  return record.tries[unitOf(job, task)]?.findLast(({ outcome }) => outcome === 'ok')
}
