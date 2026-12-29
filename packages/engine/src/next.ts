import type { JobKind, ModelChoice, Stage } from '@studio/project'
import type { AskedAbout, Happening } from './events.ts'
import { decide, isSameModel, nameOf, type Decision } from './policy.ts'
import { unproven } from './proof.ts'
import { NEW_TESTS, taskOf, TEST_IS_RIGHT, TEST_IS_WRONG, TRY_AGAIN, unitOf, type AppRecord, type TaskRecord } from './record.ts'
import { needsTests } from './rules.ts'

export const MOST_QUESTIONS = 12
/** How often one model may correct a file that Studio can't use. */
const WRITING_ATTEMPTS = 3
const LESSON_ATTEMPTS = 2

export interface JobStep { do: 'job'; job: JobKind; task: string | null; model: ModelChoice; attempt: number }

export type Step =
  | JobStep
  /** Nothing to run, only something to write down. */
  | { do: 'note'; event: Happening }
  | { do: 'save' | 'prepare' | 'save-brief' | 'apply-look' | 'check-changes' | 'report' }
  | { do: 'confirm-tests' | 'check-work'; task: string }

export type IsCloud = (model: ModelChoice) => boolean

/** What Studio does next with an app, or null when it's the user's turn or everything is done. Depends only on the journal. */
export function nextStep(record: AppRecord, isCloud: IsCloud): Step | null {
  if (record.paused || record.hold) return null
  if (record.commit !== record.moved) return { do: 'save' }
  if (record.unchecked) return { do: 'check-changes' }
  const job = (kind: JobKind, task: TaskRecord | null = null) => jobStep(record, isCloud, kind, task)

  if (!record.questionsDone) {
    if (record.questions.at(-1)?.open) return null
    return record.questions.length < MOST_QUESTIONS ? job('questions') : { do: 'note', event: { is: 'questions-done' } }
  }
  if (!record.written) return job('brief')
  if (!record.commit) return { do: 'prepare' }
  if (!record.briefApproved) return null
  if (!record.briefSaved) return { do: 'save-brief' }

  if (record.request !== null && !record.planned) return job('plan')
  if (record.lookWanted) {
    if (!isLookOpen(record) || record.comments.length > 0) return job('look')
    return record.look!.approved === null ? null : { do: 'apply-look' }
  }
  if (!record.planned) return job('plan')

  if (record.lesson) return job('lesson', taskOf(record, record.lesson.task))
  const task = nextTask(record)
  if (task) return worksAsBefore(record, task) ? askAboutPassing(task, 'Its old tests had to go.') : taskStep(task, job, needsTests(record.brief!, task.task))
  if (record.tasks.some(({ evidence }) => evidence === null)) return null // Stuck, and the user knows.
  if (record.outdated) return { do: 'check-changes' }
  const open = unproven(record.brief!.requirements, record.tasks)
  if (open.length > 0) return note({ is: 'held', for: 'problem', unit: null, detail: `Every part is built, but not everything is shown to work, so Studio doesn't call this finished:\n${open.join('\n')}` })
  return record.reported ? null : { do: 'report' }
}

/** Whether the user is choosing, or has just chosen, a look. One that the project has already belongs to an earlier round. */
export function isLookOpen({ look, lookWanted }: AppRecord): boolean {
  return lookWanted && look !== null && !look.applied
}

/** The only way to call an app done: every part is finished, and together they show every criterion of the brief. */
export function isDone(record: AppRecord): boolean {
  return record.brief !== null && record.planned && record.reported && !record.lookWanted && !record.lesson && !record.unchecked && !record.outdated
    && record.commit === record.moved
    && record.tasks.length > 0 && record.tasks.every(({ evidence }) => evidence !== null)
    && unproven(record.brief.requirements, record.tasks).length === 0
}

/** Stays with the task it was on, else takes the first that can start. */
function nextTask({ tasks, current }: AppRecord): TaskRecord | undefined {
  const finished = new Set(tasks.filter(({ evidence }) => evidence !== null).map(({ task }) => task.id))
  const ready = tasks.filter(({ task, evidence, stuck }) => evidence === null && !stuck && task.dependsOn.every((id) => finished.has(id)))
  return ready.find(({ task }) => task.id === current) ?? ready[0]
}

function taskStep(record: TaskRecord, job: (kind: JobKind, task: TaskRecord) => Step, isTested: boolean): Step {
  const { task, tests, testsConfirmed, work, dispute, compared } = record
  if (work) return { do: 'check-work', task: task.id }
  if (!isTested) return job('build', record)
  if (dispute !== null) return compared ? askAboutDispute(record, dispute) : job('dispute', record)
  if (!tests) return job('tests', record)
  if (!testsConfirmed) return { do: 'confirm-tests', task: task.id }
  return job('build', record)
}

/** The criteria of a finished part that lost its tests work already, so more tries at tests that fail can't help. */
function worksAsBefore({ tasks, brief }: AppRecord, { task, passing, testsConfirmed }: TaskRecord): boolean {
  const criteria = brief!.requirements.flatMap((each) => each.criteria).filter(({ id }) => passing?.criteria.includes(id))
  return !testsConfirmed && criteria.length > 0
    && criteria.every(({ id, text }) => tasks.some((other) => other.task.id !== task.id && other.evidence?.words?.[id] === text))
}

const STAGE_OF: Record<Exclude<JobKind, 'lesson'>, Stage> = {
  questions: 'questions', brief: 'questions', look: 'design', plan: 'planning', tests: 'tests', dispute: 'tests', build: 'building',
}

function jobStep(record: AppRecord, isCloud: IsCloud, job: JobKind, task: TaskRecord | null): Step {
  const { settings, lesson } = record
  const id = task?.task.id ?? null
  const reached = limitReached(record)
  if (reached) return note(job === 'lesson' ? noLesson('A limit was reached.') : { is: 'held', for: 'limit', detail: reached, unit: null })

  const unpriced = unpricedModel(record, isCloud)
  if (unpriced) return note(job === 'lesson' ? noLesson('The cost limit may be reached.') : { is: 'held', for: 'no-cost', detail: unpriced, unit: null })

  const models = job === 'lesson' ? [lesson!.fixed.model] : settings.models[STAGE_OF[job]]
  const attempts = job === 'build' ? settings.limits.attempts : job === 'lesson' ? LESSON_ATTEMPTS : WRITING_ATTEMPTS
  const unit = unitOf(job, id)
  const decision = decide(record.tries[unit] ?? [], models, attempts, (model) => !settings.localOnly || !isCloud(model))
  if (decision.do === 'try') return { do: 'job', job, task: id, model: decision.model, attempt: decision.attempt }
  if (job === 'lesson') return note(noLesson(decision.do === 'pause' ? decision.detail : decision.problems.join(' ')))
  if (decision.do === 'pause') return note({ is: 'held', for: decision.for, detail: decision.detail, unit: null })
  if (task) return ask(task, job === 'build' || job === 'tests' ? job : 'dispute', decision, needsTests(record.brief!, task.task))
  return note({ is: 'held', for: 'problem', unit, detail: `${whoTried(decision)} couldn't write ${THE_RESULT[job]} that Studio can use. ${first(decision.problems.map(firstLine))}\nContinue to try again, or choose another model first.` })
}

const THE_RESULT: Record<JobKind, string> = {
  questions: 'a question', brief: 'a brief', look: 'a look', plan: 'a plan', tests: 'tests', build: 'code', dispute: 'a verdict', lesson: 'a lesson',
}

const note = (event: Happening): Step => ({ do: 'note', event })
const noLesson = (detail: string): Happening => ({ is: 'lesson-ended', saved: null, detail })

function limitReached({ settings: { limits }, costUsd, ms, since }: AppRecord): string | null {
  if (limits.costUsd !== null && (costUsd ?? 0) - since.costUsd >= limits.costUsd) {
    return `This app has reached its limit of $${limits.costUsd.toFixed(2)}. Everything finished is saved. Continue to allow the same again, or change the limit in its settings.`
  }
  if (limits.minutes !== null && ms - since.ms >= limits.minutes * 60_000) {
    return `This app has reached its limit of ${limits.minutes} minutes. Everything finished is saved. Continue to allow the same again, or change the limit in its settings.`
  }
  return null
}

/** A limit that can't work is worse than none, because the user relies on it. A model on this computer costs nothing. */
function unpricedModel({ settings: { limits }, unpriced, unlimited }: AppRecord, isCloud: IsCloud): string | null {
  const model = limits.costUsd === null ? undefined : unpriced.find((each) => isCloud(each) && !unlimited.some((other) => isSameModel(each, other)))
  return model
    ? `You set a limit of $${limits.costUsd!.toFixed(2)}, but ${nameOf(model)} doesn't say what its work costs, so Studio can't keep to it. Everything finished is saved. Continue to go on without the limit for this model, or choose another model first.`
    : null
}

function ask(record: TaskRecord, about: AskedAbout, decision: Extract<Decision, { do: 'give-up' }>, isTested: boolean): Step {
  const { task, passing } = record
  if (about === 'tests' && passing) return askAboutPassing(record, `${whoTried(decision)} tried.`)
  const what = { tests: 'No usable tests could be written for', build: "Studio can't finish", dispute: "Studio can't tell whether a test is right in" }[about]
  const question = `${what} “${task.title}”. ${whoTried(decision)} tried. This stands in the way:\n${first(decision.problems)}\nHow should it go on? You can also say in your own words what to do differently.`
  const choices = { tests: [TRY_AGAIN], build: isTested ? [TRY_AGAIN, NEW_TESTS] : [TRY_AGAIN], dispute: [TEST_IS_RIGHT, TEST_IS_WRONG] }[about]
  return note({ is: 'stuck', task: task.id, about, question, choices })
}

function askAboutPassing({ task }: TaskRecord, tried: string): Step {
  return note({
    is: 'stuck', task: task.id, about: 'tests', choices: [TRY_AGAIN],
    question: `The new tests for “${task.title}” pass already, although nothing is built for them. ${tried} Either it works already, or the tests look at the wrong thing. How should it go on?`,
  })
}

export function askAboutDispute({ task }: TaskRecord, dispute: string): Step {
  return note({
    is: 'stuck', task: task.id, about: 'dispute', choices: [TEST_IS_RIGHT, TEST_IS_WRONG],
    question: `Whoever builds “${task.title}” says that one of its tests is wrong:\n${first([dispute])}\nWhat did you mean? You can also say it in your own words.`,
  })
}

function whoTried({ tried, unavailable }: Extract<Decision, { do: 'give-up' }>): string {
  const names = tried.map(({ model, times }) => `${model} (${times === 1 ? 'once' : `${times} times`})`).join(' and ')
  return unavailable.length === 0 ? names : `${names}, with ${unavailable.join('; ')},`
}

/** Enough to recognise the problem. The packets hold all of it. */
/** The lines after it quote the file, which helps the agent and not the user. */
const firstLine = (problem: string) => problem.trim().split('\n')[0]!.replace(/:$/, '.')

function first(problems: string[]): string {
  const [problem = 'No reason was given.', ...more] = problems
  const short = problem.length > 400 ? `${problem.slice(0, 400)}…` : problem
  return more.length === 0 ? short : `${short} (and ${more.length} more)`
}
