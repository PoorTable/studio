import { toYaml, type CheckName } from '@studio/project'
import type { App } from '../app.ts'
import type { Outcome } from '../events.ts'
import { hintPart, hintsFor } from '../hints.ts'
import { hire, tried } from '../hire.ts'
import { blobHash, readResult } from '../leftovers.ts'
import type { JobStep } from '../next.ts'
import { compose, inShort, type Part } from '../packets.ts'
import { isSameModel, type Try } from '../policy.ts'
import { taskOf, type TaskRecord } from '../record.ts'
import type { Files, Tree } from '../repository.ts'
import { requirementsWith } from '../rules.ts'
import { lastFailure, limitFor, problemPart, tooSmall } from '../writing.ts'
import { componentsPart, notesPart } from './shared.ts'
import { testFiles } from './tests.ts'

/** Where the builder may say that a test is wrong. Never becomes part of the project. */
export const DISPUTE = 'studio-dispute.md'

/** What the project installs. Only a plan that lists packages opens these. */
const PACKAGE_FILES = ['package.json', 'package-lock.json']

const STUDIO = 'studio/'

const WHAT_CHECKS_REJECT: Record<CheckName, string> = {
  scope: 'changes to files other than those above',
  code: 'type errors, lint errors and circular dependencies',
  modules: "using another module except through its public file, or one that the plan doesn't allow",
  design: 'colors, fonts and sizes that are not from the design tokens, and copies of shared components',
  unit: 'any unit test that fails, also in earlier parts',
  acceptance: "any criterion that doesn't work in a real browser, at phone and desktop width",
  accessibility: 'problems for people who use a keyboard or a screen reader, and too little contrast',
  appearance: 'visual changes to parts that are finished',
}

/** Lets an agent build one task in a copy, and takes out of it what may count. Checks come later. */
export async function build(app: App, step: JobStep): Promise<void> {
  const { record, repository, workshop, options } = app
  const base = record.commit!
  const own = taskOf(record, step.task!)
  const { task } = own
  const tests = own.tests ? await repository.onto(base, own.tests, `${task.id}/tests`) : base
  if (!tests) return app.append({ is: 'dropped', task: task.id, what: 'tests' })

  // When the user was wrong about a part that works already, the checks have said why.
  const last = lastFailure(app, step) ?? (own.neverFailed.length > 0 && own.refused ? { model: step.model, outcome: 'failed' as const, problems: own.refused.problems, draft: null, hints: [] } : undefined)
  const limit = await limitFor(app, step)
  const hints = await hintsFor(app, step, base, last ? last.problems.join('\n') : `${task.title}\n${task.details}`, limit)
  const isSame = last !== undefined && isSameModel(last.model, step.model)
  const draft = isSame && last.draft ? await repository.onto(base, { base: await repository.parentOf(last.draft), commit: last.draft }, `${task.id}/draft`) : null
  const prompt = compose(intro(options.blueprint.label), [...await partsFor(app, own, tests, last, draft !== null), hintPart(hints)], limit)
  if ('needs' in prompt) return app.append(tooSmall(step, prompt.needs, limit))

  // The last try may have asked for packages that can't be installed.
  const packages = draft && await workshop.hasPackages(draft) ? draft : tests
  const copy = await workshop.copy('job', draft ?? tests, { head: tests, packages, signal: app.signal })
  const rules = await workshop.fresh('rules')
  try {
    const ended = await hire(app, step, copy, prompt.text)
    /** The files are thrown away, so the last try that left something still counts for the next one. */
    const failed = (outcome: Outcome, problems: string[]) =>
      app.append(tried(step, { ...ended, outcome, problems: [...problems, ...(isSame ? last.problems : [])] }, { hints, draft: isSame ? last.draft : null }))
    if (ended.outcome !== 'ok') return failed(ended.outcome, ended.problems)

    const { files, problems, isTooMuch } = await readResult(repository, base, copy, rules)
    if (isTooMuch) return failed('failed', problems)
    const dispute = files.get(DISPUTE)
    files.delete(DISPUTE)
    const [before, withTests] = [await repository.tree(base), await repository.tree(tests)]
    const closed = [
      ...testFiles(options, [...task.criteria, ...own.retests]), ...(task.packages.length > 0 ? [] : PACKAGE_FILES),
      ...[...files.keys()].filter((path) => path.startsWith(STUDIO)),
    ]
    problems.push(...putBack(files, before, withTests, closed))
    // Where some of it works already, maybe all of it does. The checks find out.
    if (problems.length === 0 && dispute == null && own.neverFailed.length === 0 && isSameAs(files, before, withTests)) problems.push("Nothing was changed, so the part isn't built.")

    const commit = await repository.write({ parent: base, files, message: `Work on ${task.id}`, name: `${task.id}/work` })
    if (problems.length > 0) return app.append(tried(step, { ...ended, outcome: 'failed', problems: inShort(problems) }, { hints, draft: commit }))
    app.append(
      tried(step, ended, { hints, draft: commit }),
      { is: 'work-drafted', task: task.id, base, commit, dispute: Buffer.isBuffer(dispute) ? dispute.toString('utf8').trim().slice(0, 4000) || null : null },
    )
  } finally {
    await workshop.remove(copy)
    await workshop.remove(rules)
  }
}

/** Undoes changes to files that this job may not touch, so the next try goes on from a clean state, and names them. */
function putBack(files: Files, before: Tree, wanted: Tree, paths: string[]): string[] {
  return paths.flatMap((path) => {
    const content = files.has(path) ? files.get(path)! : before.get(path) ?? null
    const hash = Buffer.isBuffer(content) ? blobHash(content) : content?.hash
    const right = wanted.get(path)
    if (hash === right?.hash) return []
    if (right?.hash === before.get(path)?.hash) files.delete(path)
    else files.set(path, right ?? null)
    if (path.startsWith(STUDIO)) return [`${path} was changed. The folder ${STUDIO} holds the brief, the plan and the proof, and only Studio writes there.`]
    return PACKAGE_FILES.includes(path)
      ? [`${path} was changed, but the plan adds no package to this part. Do it without one.`]
      : [`${path} was changed. Nobody may change the tests of the part they build. If you're sure that a test contradicts what has to work, say why in ${DISPUTE}.`]
  })
}

function isSameAs(files: Files, before: Tree, after: Tree): boolean {
  return [...files].every(([path, content]) => {
    const hash = Buffer.isBuffer(content) ? blobHash(content) : content?.hash
    return hash === after.get(path)?.hash
  }) && [...after].every(([path, { hash }]) => files.has(path) || before.get(path)?.hash === hash)
}

function intro(label: string): string {
  return `You build one part of a product: ${label}. Work only in the current folder, and only on this part. Studio runs its own checks on the files afterwards and doesn't read what you say. Nobody can answer questions, so decide yourself and finish the work.`
}

async function partsFor({ record, options, repository }: App, { task, notes }: TaskRecord, tests: string, last: Try | undefined, goesOn: boolean): Promise<Part[]> {
  const { blueprint } = options
  const module = record.architecture!.modules.find(({ name }) => name === task.module)!
  const written = await repository.tree(tests)
  const read = async (path: string) => (await repository.read(tests, path))?.toString('utf8') ?? ''
  const uses = await Promise.all(module.uses.map(async (name) => ({ path: publicFile(name), text: await read(publicFile(name)) })))
  const own = testFiles(options, task.criteria).filter((path) => written.has(path))
  const mayChange = [
    `- everything in src/features/${module.name}/ (${module.purpose}). Others use it only through ${publicFile(module.name)}.`,
    ...task.files.map((file) => `- ${file}`),
    ...task.components.map((name) => `- src/ui/, only to add the new shared component ${name}`),
    ...(task.packages.length > 0 ? [`- ${PACKAGE_FILES.join(' and ')}, only to add ${task.packages.join(', ')}`] : []),
  ]
  return [
    problemPart(last),
    { title: 'Where to go on', must: true, text: last ? (goesOn ? 'The files of the last try are here. Fix what was refused, and keep what is right.' : 'The files of the last try are gone. Build the part from the start, without the same mistakes.') : '' },
    { title: 'What has to work afterwards', from: 'the user', text: toYaml(requirementsWith(record.brief!, task.criteria)), must: true },
    { title: `The part to build: ${task.title}`, from: 'the plan', text: task.details, must: true },
    { title: 'Names that the tests look for', from: 'the plan', text: task.names.map(({ role, name, page }) => `- ${role} “${name}” on ${page}`).join('\n'), must: true },
    ...notesPart(notes),
    { title: 'Files you may change', text: mayChange.join('\n'), must: true },
    {
      title: 'Tests that have to pass', must: true,
      text: own.length === 0 ? '' : `${own.map((path) => `- ${path}`).join('\n')}\nDon't change them. If you're sure that one contradicts what has to work, say why in ${DISPUTE}.`,
    },
    { title: 'What the checks reject', text: blueprint.checks.names.map((name) => `- ${name}: ${WHAT_CHECKS_REJECT[name]}`).join('\n'), must: true },
    { title: 'Rules of the project', text: blueprint.rules },
    componentsPart(await blueprint.components(repository.folder)),
    { title: 'Design tokens', from: 'the project', text: tokenNames(await read('studio/design/tokens.json')) },
    ...uses.filter(({ text }) => text !== '').map(({ path, text }) => ({ title: `Public file of another module: ${path}`, from: 'the project', text })),
  ]
}

function publicFile(module: string): string {
  return `src/features/${module}/index.ts`
}

/** The names of all tokens, such as `color.primary`. */
function tokenNames(json: string): string {
  const names: string[] = []
  const walk = (value: unknown, path: string[]) => {
    if (typeof value !== 'object' || value === null) return
    if ('$value' in value) return void names.push(path.join('.'))
    for (const [name, inner] of Object.entries(value)) if (!name.startsWith('$')) walk(inner, [...path, name])
  }
  try {
    walk(JSON.parse(json), [])
  } catch {
    return ''
  }
  return names.join(', ')
}
