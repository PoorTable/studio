import { toYaml } from '@studio/project'
import { cp } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { App } from '../app.ts'
import { readOwn, readResult } from '../leftovers.ts'
import { isDone } from '../next.ts'
import type { Files } from '../repository.ts'
import { isSame } from '../rules.ts'

/** Makes the project from the starter. Its folder stays as it is until the commit is in the journal. */
export async function prepare(app: App): Promise<void> {
  const { repository, workshop, options, signal } = app
  const startedAt = performance.now()
  // Now, while the user is there, and before any work on the project is paid.
  const missing = options.blueprint.checks.missing()
  if (missing) throw new Error(missing)
  await repository.create()
  const place = await workshop.fresh('starter')
  await options.blueprint.create(place, basename(app.folder))
  const commit = await repository.write({ parent: null, files: await readOwn(place), message: 'Start with the starter project', name: 'start' })
  await workshop.packagesFor(commit, signal) // Here, because it's the one step that needs the internet.
  await workshop.remove(place)
  app.append({ is: 'prepared', commit, ms: Math.round(performance.now() - startedAt) })
}

/** Brings the project's folder to what the journal says is finished. */
export async function save(app: App): Promise<void> {
  const commit = app.record.commit!
  const now = await app.repository.moveTo(commit, app.record.moved)
  await app.workshop.equipProject(now, app.signal)
  // With a commit of the user's below the work, nobody has checked both together.
  app.append(now === commit ? { is: 'moved', commit } : { is: 'adopted', commit: now })
  await forgetDrafts(app)
}

/** Refused and unfinished work would stay in the user's repository for ever. */
async function forgetDrafts({ record, repository }: App): Promise<void> {
  if (isDone(record)) await repository.forgetDrafts().catch(() => {}) // Only tidying, so the next time is soon enough.
}

export async function saveBrief(app: App): Promise<void> {
  const { record, repository } = app
  const brief = record.brief!
  const files: Files = new Map([['studio/brief.yaml', Buffer.from(toYaml(brief))]])
  if (record.plan) files.set('studio/plan.yaml', Buffer.from(toYaml(record.plan)))
  // A part that is left out was never finished, so the project has no tests of it.
  const untested = record.leftOut ? [] : await cutTests(app, files)
  const message = record.leftOut ? 'Leave something out of the brief' : record.request === null ? 'Approve the brief' : 'Approve a change to the brief'
  const commit = await repository.write({ parent: record.commit, files, message, name: 'brief' })
  app.append({ is: 'brief-saved', commit, ...(untested.length > 0 && { untested }) })
}

/**
 * Takes out the tests of what is gone, or what only a person can judge now, because they would keep asking for it.
 * Returns the criteria that stay but lost their tests, because theirs couldn't be told apart from those.
 */
async function cutTests({ record, repository, options }: App, files: Files): Promise<string[]> {
  const { testFile, withoutTests } = options.blueprint.checks
  const untested: string[] = []
  for (const old of record.before?.requirements ?? []) {
    const path = testFile(old.id)
    const text = (await repository.read(record.commit!, path))?.toString('utf8')
    if (text === undefined) continue
    const now = record.brief!.requirements.find((each) => isSame(old, each))?.criteria.filter(({ test }) => test === 'browser').map(({ id }) => id) ?? []
    const tested = old.criteria.filter(({ test }) => test === 'browser').map(({ id }) => id)
    const cut = now.length > 0 ? withoutTests(text, tested.filter((id) => !now.includes(id))) : null
    if (cut === text) continue
    files.set(path, cut === null ? null : Buffer.from(cut))
    if (cut === null) untested.push(...tested.filter((id) => now.includes(id)))
  }
  return untested
}

export async function applyLook(app: App): Promise<void> {
  const { record, repository, workshop, options } = app
  const base = record.commit!
  const { proposal, approved } = record.look!
  const direction = proposal.directions[approved!]!
  const brief = { ...record.brief!, name: record.brief!.name ?? direction.productName }
  const copy = await workshop.copy('look', base, { signal: app.signal })
  await options.blueprint.applyLook(copy, direction)
  const { files, problems } = await inRules(app, (rules) => readResult(repository, base, copy, rules))
  if (problems.length > 0) throw new Error(`The look can't be saved: ${problems.join(' ')}`)
  await workshop.remove(copy)
  files.set('studio/brief.yaml', Buffer.from(toYaml(brief)))
  app.append({ is: 'look-applied', brief, commit: await repository.write({ parent: base, files, message: `Use the look “${direction.name}”`, name: 'look' }) })
}

/** Lets the reports be written in a copy with the whole history, and takes only their own files from it. */
export async function report(app: App): Promise<void> {
  const { record, repository, workshop, options } = app
  const base = record.commit!
  if (!options.report) {
    app.append({ is: 'reported', commit: null, problem: null })
    return forgetDrafts(app)
  }
  const copy = await workshop.copy('report', base, { history: null, signal: app.signal })
  let problem: string | null = null
  try {
    // Recordings aren't in Git, but the reports link to those that are there.
    await cp(join(app.folder, EVIDENCE), join(copy, EVIDENCE), { recursive: true, force: false }).catch(() => {})
    await options.report(copy).catch((error: Error) => { problem = error.message })
    const { files, problems, isTooMuch } = await inRules(app, (rules) => readResult(repository, base, copy, rules))
    if (isTooMuch) problem ??= problems.join(' ')
    const isPage = (path: string) => path.startsWith(`${EVIDENCE}/`) && path.endsWith('.html')
    // The proof itself is saved, and pages can be written again. Old ones must not keep saying that all is well.
    const pages: Files = new Map(problem === null
      ? [...files].filter(([path]) => isPage(path))
      : [...(await repository.tree(base)).keys()].filter(isPage).map((path) => [path, null]))
    const commit = pages.size > 0 ? await repository.write({ parent: base, files: pages, message: problem === null ? 'Write the reports' : 'Remove the old reports', name: 'report' }) : null
    app.append({ is: 'reported', commit, problem })
  } finally {
    await workshop.remove(copy)
  }
  await forgetDrafts(app)
}

const EVIDENCE = 'studio/evidence'

async function inRules<T>(app: App, use: (rules: string) => Promise<T>): Promise<T> {
  const rules = await app.workshop.fresh('rules')
  try {
    return await use(rules)
  } finally {
    await app.workshop.remove(rules)
  }
}
