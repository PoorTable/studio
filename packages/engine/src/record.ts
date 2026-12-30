import type { Architecture, Brief, CheckResult, Direction, JobKind, Look, LookChange, Message, ModelChoice, Plan, Settings, Task, TaskEvidence } from '@studio/project'
import { said } from './conversation.ts'
import type { AskedAbout, Event, Fixed, OpenQuestion } from './events.ts'
import { isSameModel, type Try } from './policy.ts'
import { builtRequirements, stillOwed } from './leaving.ts'
import { describedAgain, openCriteria } from './rules.ts'

/** Work that waits outside the project's branch, as one commit on top of `base`. */
export interface Draft { base: string; commit: string }

export interface TaskRecord {
  task: Task
  /** Finished criteria that this task only has to test again. */
  retests: string[]
  tests: Draft & { words: Record<string, string> } | null
  /** Whether the tests were seen to fail for the right reason. */
  testsConfirmed: boolean
  /** The last tests, when all that was wrong with them is that these criteria work already. */
  passing: { criteria: string[]; tests: NonNullable<TaskRecord['tests']> } | null
  /** Criteria that work already, as the user said. Nobody has seen their tests fail. */
  neverFailed: string[]
  /** Built, and waiting for the checks. */
  work: Draft & { dispute: string | null } | null
  /** The builder says a test is wrong, and nobody has looked yet. */
  dispute: string | null
  /** A fresh job has compared the tests with the brief once. The next dispute goes to the user. */
  compared: boolean
  /** What a verdict or the user said, for the next packets. */
  notes: { from: 'user' | 'agent'; text: string }[]
  stuck: { about: AskedAbout; question: string; choices: string[] } | null
  checks: CheckResult[]
  /** The latest work that the checks refused, as long as the tests stay the same. */
  refused: { commit: string; problems: string[]; check: string | null } | null
  /** Builds that counted, over all models and fresh starts. */
  builds: number
  model: ModelChoice | null
  attempt: number
  costUsd: number | null
  evidence: TaskEvidence | null
  /** Which approved look it was built with. */
  look: number
}

/** Everything that follows from an app's journal. */
export interface AppRecord {
  id: string
  idea: string
  settings: Settings
  paused: boolean
  hold: { for: 'sign-in' | 'limit' | 'no-cost' | 'problem'; detail: string; unit: string | null } | null
  messages: Message[]

  /** What the user asked for in a finished app, or null while the first version is built. */
  request: string | null
  /** What is built when the change starts: the whole approved brief, or less if the user asked while a part was stuck. */
  before: Brief | null
  /** Whether less than the approved brief was built then. */
  cutShort: boolean
  questions: { question: OpenQuestion; answer: string | null; open: boolean }[]
  questionsDone: boolean
  written: Brief | null
  brief: Brief | null
  briefApproved: boolean
  briefSaved: boolean
  /** The brief to save is the approved one without a part, so its tests have no say in it. */
  leftOut: boolean

  lookWanted: boolean
  look: { proposal: Look; changed: LookChange[]; approved: number | null; applied: boolean } | null
  comments: string[]
  /** The look that the project has now, and how many there have been. */
  direction: Direction | null
  looks: number

  architecture: Architecture | null
  plan: Plan | null
  planned: boolean
  tasks: TaskRecord[]
  /** How many of them belong to earlier rounds. */
  earlier: number
  /** Parts that were taken out of the plan. A job for one of them may still end. */
  gone: string[]
  /** Finished criteria that a dropped part should have tested again. */
  owed: string[]
  /** The task that was worked on last. */
  current: string | null
  lesson: { task: string; fixed: Fixed } | null
  reported: boolean

  /** The last commit that belongs to the project, and the last that its folder is known to have. */
  commit: string | null
  moved: string | null
  /** The last commit that changed what people see. */
  shown: string | null
  /** The user changed the project, and no check has looked at it yet. */
  unchecked: boolean
  /** The newest result is about a project without the user's changes, so the app can't be done. */
  outdated: boolean

  /** What was tried since the last fresh start, by `unitOf`. */
  tries: Record<string, Try[]>
  job: { job: JobKind; task: string | null; model: ModelChoice; attempt: number } | null
  /** Every model that has received something. */
  asked: ModelChoice[]
  costUsd: number | null
  ms: number
  /** Cost and time when the limits started counting. */
  since: { costUsd: number; ms: number }
  /** Models that finished a job without saying what it cost, and those with which the user goes on nevertheless. */
  unpriced: ModelChoice[]
  unlimited: ModelChoice[]
}

/** One piece of work that is tried until it succeeds. */
export function unitOf(job: JobKind, task: string | null): string {
  return task === null ? job : `${job}:${task}`
}

export function recordOf(events: Event[]): AppRecord {
  const [first, ...rest] = events
  if (first?.is !== 'created') throw new Error("The journal doesn't start with a new app.")
  const record: AppRecord = {
    id: first.id, idea: first.idea, settings: first.settings, paused: false, hold: null, messages: [],
    request: null, before: null, cutShort: false, questions: [], questionsDone: false, written: null, brief: null, briefApproved: false, briefSaved: false, leftOut: false,
    lookWanted: true, look: null, comments: [], direction: null, looks: 0,
    architecture: null, plan: null, planned: false, tasks: [], earlier: 0, gone: [], owed: [], current: null, lesson: null, reported: false,
    commit: null, moved: null, shown: null, unchecked: false, outdated: false, tries: {}, job: null, asked: [], costUsd: null, ms: 0, since: { costUsd: 0, ms: 0 }, unpriced: [], unlimited: [],
  }
  record.messages.push(...said(first, record))
  for (const event of rest) apply(record, event)
  return record
}

/** Brings a record up to date with the next event. Looks at nothing but these two. */
export function apply(record: AppRecord, event: Event): void {
  if (isAboutGonePart(record, event)) return addCost(record, event)
  record.messages.push(...said(event, record))
  if ('ms' in event) record.ms += event.ms
  if ('commit' in event && event.commit !== null && !isDraft(event)) record.commit = event.commit
  if (event.is === 'look-applied' || event.is === 'task-done' || event.is === 'adopted') record.shown = event.commit
  const task = 'task' in event && event.task !== null ? taskOf(record, event.task) : undefined

  switch (event.is) {
    case 'created': throw new Error('The journal starts the same app twice.')
    case 'settings': record.settings = event.settings; break
    case 'paused': record.paused = true; break
    case 'held': record.hold = { for: event.for, detail: event.detail, unit: event.unit }; break
    case 'continued': goOn(record); break

    case 'started':
      record.job = { job: event.job, task: event.task, model: event.model, attempt: event.attempt }
      record.current = event.task ?? record.current
      if (!record.asked.some((each) => isSameModel(each, event.model))) record.asked.push(event.model)
      if (task && event.job === 'build') Object.assign(task, { model: event.model, attempt: event.attempt, checks: [] })
      if (task && event.job === 'tests') Object.assign(task, { model: event.model, attempt: event.attempt, passing: null })
      break
    case 'tried': {
      record.job = null
      const { job, model, outcome, problems, draft, hints, costUsd } = event
      ;(record.tries[unitOf(job, event.task)] ??= []).push({ model, outcome, problems, draft, hints })
      if (costUsd !== null) record.costUsd = (record.costUsd ?? 0) + costUsd
      if (outcome === 'ok' && costUsd === null && !record.unpriced.some((each) => isSameModel(each, model))) record.unpriced.push(model)
      if (task && costUsd !== null) task.costUsd = (task.costUsd ?? 0) + costUsd
      if (task && job === 'build' && (outcome === 'ok' || outcome === 'failed')) task.builds++
      break
    }

    case 'asked': record.questions.push({ question: event.question, answer: null, open: true }); record.tries.questions = []; break
    case 'answered': Object.assign(record.questions.at(-1)!, { answer: event.answer, open: false }); break
    case 'questions-done': record.questionsDone = true; break
    case 'brief-written': record.written = event.brief; record.questionsDone = true; break
    case 'brief-approved':
      Object.assign(record, { brief: event.brief, briefApproved: true })
      if (record.cutShort && openCriteria(record.before, event.brief).length === 0) {
        record.planned = true // Everything that is left is built already.
        testAgain(record, [...describedAgain(record.before, event.brief), ...record.owed])
      }
      break
    case 'prepared': break
    case 'brief-saved':
      Object.assign(record, { briefSaved: true, leftOut: false })
      if (event.untested?.length) Object.assign(record, { before: without(record.before!, event.untested), planned: false })
      break

    case 'look-proposed': record.look = { proposal: event.look, changed: event.changed ?? [], approved: null, applied: false }; record.comments = []; record.tries.look = []; break
    case 'look-commented': record.comments.push(event.text); break
    case 'look-approved': record.look!.approved = event.direction; break
    case 'look-applied': {
      const direction = record.look!.proposal.directions[record.look!.approved!]!
      record.look!.applied = true
      if (JSON.stringify(direction) !== JSON.stringify(record.direction)) record.looks++
      Object.assign(record, { direction, brief: event.brief, lookWanted: false })
      break
    }
    case 'planned': {
      const added = event.plan.tasks.filter(({ id }) => event.added.includes(id))
      Object.assign(record, { architecture: event.architecture, plan: event.plan, planned: true, current: null })
      // A change keeps the approved look, unless it adds something to it.
      if (record.request !== null) record.lookWanted = added.some(({ components }) => components.length > 0)
      // Tested with the last task, when nothing else changes any more.
      record.tasks.push(...added.map((each) => newTask(each)))
      const open = openCriteria(record.before, record.brief!).map(({ id }) => id)
      testAgain(record, [...describedAgain(record.before, record.brief!), ...record.owed.filter((id) => !open.includes(id))])
      break
    }

    case 'tests-drafted': Object.assign(task!, { tests: { base: event.base, commit: event.commit, words: event.words }, testsConfirmed: false }); break
    case 'tests-confirmed': task!.testsConfirmed = true; break
    case 'tests-refused':
      Object.assign(task!, { tests: null, passing: event.passing?.length ? { criteria: event.passing, tests: task!.tests! } : null })
      failLast(record, 'tests', event.task, event.problems)
      break
    case 'work-drafted': task!.work = { base: event.base, commit: event.commit, dispute: event.dispute }; break
    case 'work-refused': {
      const { commit, dispute } = task!.work!
      Object.assign(task!, {
        checks: event.checks, work: null, dispute,
        refused: { commit, problems: event.problems, check: event.checks.find(({ outcome }) => outcome === 'failed')?.check ?? null },
      })
      failLast(record, 'build', event.task, event.problems, commit)
      break
    }
    case 'verdict': {
      const { verdict, reason } = event.verdict
      Object.assign(task!, { dispute: null, compared: true })
      if (verdict !== 'unclear') task!.notes.push({ from: 'agent', text: reason })
      if (verdict === 'test-is-wrong') newTests(record, task!)
      break
    }
    case 'dropped': if (event.what === 'tests') newTests(record, task!); else task!.work = null; break
    case 'stuck': task!.stuck = { about: event.about, question: event.question, choices: event.choices }; break
    case 'helped': helped(record, task!, event.answer); break
    case 'works-already': {
      const { tests } = task!.passing!
      // With nothing left to build, the tests are the whole work.
      const work = task!.task.criteria.every((id) => event.criteria.includes(id)) ? { base: tests.base, commit: tests.commit, dispute: null } : null
      Object.assign(task!, { stuck: null, passing: null, tests, testsConfirmed: true, neverFailed: event.criteria, work })
      break
    }
    case 'left-out': {
      const owed = record.tasks.filter(({ task }) => event.tasks.includes(task.id)).flatMap(({ retests }) => retests)
      drop(record, event.tasks)
      Object.assign(record, { brief: event.brief, briefSaved: false, leftOut: true })
      testAgain(record, owed)
      break
    }
    case 'task-done':
      Object.assign(task!, { evidence: event.evidence, checks: event.evidence.checks, work: null, dispute: null, look: record.looks })
      record.outdated = false // The checks have just seen the whole project.
      forgetTested(record, task!)
      record.lesson = event.fixed && { task: event.task, fixed: event.fixed }
      break
    case 'lesson-ended': record.lesson = null; break
    case 'reported': record.reported = true; break

    case 'moved': record.moved = event.commit; break
    case 'adopted': {
      const isProven = record.tasks.some(({ evidence }) => evidence !== null)
      Object.assign(record, { moved: event.commit, unchecked: isProven, outdated: isProven, reported: false })
      break
    }
    case 'adopted-checked':
      record.unchecked = false
      if (event.evidence === null) break
      record.outdated = false
      taskOf(record, event.evidence.task).evidence = event.evidence
      forgetTested(record, taskOf(record, event.evidence.task))
      break

    case 'check-asked': record.reported = false; break // Whatever changed is found before the next step, as always.

    case 'change-asked': {
      const open = record.tasks.filter(({ evidence }) => evidence === null)
      const before = open.length > 0 ? { ...record.brief!, requirements: builtRequirements(record) } : record.brief
      drop(record, open.map(({ task }) => task.id))
      Object.assign(record, {
        request: event.text, before, cutShort: open.length > 0, owed: open.flatMap(({ retests }) => retests), earlier: record.tasks.length, questions: [], questionsDone: false, written: null, briefApproved: false, briefSaved: false,
        planned: false, reported: false, tries: {}, since: { costUsd: record.costUsd ?? 0, ms: record.ms },
      })
      break
    }
    default: event satisfies never
  }
}

/** What the user may call working already: only what Studio itself found, and only while it asks about exactly that. */
export function passingOf(task: TaskRecord | undefined): string[] | null {
  return task?.stuck?.about === 'tests' ? task.passing?.criteria ?? null : null
}

/** Drafts wait outside the project's branch. */
function isDraft({ is }: Event): boolean {
  return is === 'tests-drafted' || is === 'work-drafted'
}

export function taskOf(record: AppRecord, id: string): TaskRecord {
  const task = record.tasks.find((each) => each.task.id === id)
  if (!task) throw new Error(`The journal names ${id}, which isn't in the plan.`)
  return task
}

/** Only the user can have taken it out. Any other name that isn't in the plan means that the journal is damaged. */
function isAboutGonePart({ tasks, gone }: AppRecord, event: Event): boolean {
  return 'task' in event && event.task !== null && gone.includes(event.task) && !tasks.some(({ task }) => task.id === event.task)
}

function addCost(record: AppRecord, event: Event): void {
  if ('ms' in event) record.ms += event.ms
  if (event.is !== 'tried') return
  record.job = null
  if (event.costUsd !== null) record.costUsd = (record.costUsd ?? 0) + event.costUsd
}

/** Takes parts that aren't finished out of the plan. */
function drop(record: AppRecord, ids: string[]): void {
  const isLeft = (id: string) => !ids.includes(id)
  record.gone.push(...ids)
  record.tasks = record.tasks.filter(({ task }) => isLeft(task.id))
  const tasks = record.plan?.tasks.filter(({ id }) => isLeft(id)) ?? []
  if (tasks.length > 0) record.plan = { tasks }
  else Object.assign(record, { plan: null, architecture: null })
  for (const id of ids) for (const job of ['tests', 'build', 'dispute'] as const) delete record.tries[unitOf(job, id)]
}

/** Finished criteria are tested again with the last part, when nothing else changes any more. */
function testAgain(record: AppRecord, criteria: string[]): void {
  const last = record.tasks.at(-1)
  if (!last) return
  last.retests = [...new Set([...last.retests, ...stillOwed(criteria, record.brief!, record.tasks)])]
  record.owed = []
  if (last.evidence && last.retests.length > 0) record.outdated = true
}

function forgetTested(record: AppRecord, task: TaskRecord): void {
  task.retests = task.retests.filter((id) => !task.evidence!.criteria.some((each) => each.id === id))
  if (task.retests.length > 0) record.outdated = true
}

function without(brief: Brief, criteria: string[]): Brief {
  const requirements = brief.requirements.map((each) => ({ ...each, criteria: each.criteria.filter(({ id }) => !criteria.includes(id)) }))
  return { ...brief, requirements: requirements.filter((each) => each.criteria.length > 0) }
}

function newTask(task: Task): TaskRecord {
  return {
    task, retests: [], tests: null, testsConfirmed: false, passing: null, neverFailed: [], work: null, dispute: null, compared: false, notes: [], stuck: null, checks: [], refused: null,
    builds: 0, model: null, attempt: 0, costUsd: null, evidence: null, look: 0,
  }
}

/** The job seemed fine until Studio looked at its result. */
function failLast(record: AppRecord, job: 'tests' | 'build', task: string, problems: string[], draft?: string): void {
  const last = record.tries[unitOf(job, task)]?.at(-1)
  if (last) Object.assign(last, { outcome: 'failed', problems, ...(draft && { draft }) })
}

/** New tests also mean a fresh start for whoever builds, because the old failures say nothing about them. */
function newTests(record: AppRecord, task: TaskRecord): void {
  Object.assign(task, { tests: null, testsConfirmed: false, passing: null, neverFailed: [], work: null, refused: null })
  record.tries[unitOf('tests', task.task.id)] = []
  record.tries[unitOf('build', task.task.id)] = []
}

export const TRY_AGAIN = 'Try again'
export const NEW_TESTS = 'Write its tests again'
export const TEST_IS_RIGHT = 'The test is right'
export const TEST_IS_WRONG = 'The test is wrong'

function helped(record: AppRecord, task: TaskRecord, answer: string): void {
  const { about } = task.stuck!
  const isChoice = [TRY_AGAIN, NEW_TESTS, TEST_IS_RIGHT, TEST_IS_WRONG].includes(answer)
  if (!isChoice) task.notes.push({ from: 'user', text: answer })
  if (answer === TEST_IS_RIGHT) task.notes.push({ from: 'user', text: 'The test is right.' })
  Object.assign(task, { stuck: null, dispute: null })
  record.tries[unitOf('build', task.task.id)] = []
  record.tries[unitOf('dispute', task.task.id)] = []
  // What the user says about a dispute is about the test, so words of their own change the test too.
  if (about === 'tests' || answer === NEW_TESTS || answer === TEST_IS_WRONG || (about === 'dispute' && !isChoice)) newTests(record, task)
}

function goOn(record: AppRecord): void {
  // After a limit, the user allows the same amount once more.
  if (record.hold?.for === 'limit') record.since = { costUsd: record.costUsd ?? 0, ms: record.ms }
  if (record.hold?.for === 'no-cost') record.unlimited = [...record.unpriced]
  // The provider may be back, or the user has signed in. Attempts that failed still count.
  for (const [unit, tries] of Object.entries(record.tries)) {
    record.tries[unit] = tries.filter(({ outcome }) => outcome !== 'unavailable' && outcome !== 'no-sign-in')
  }
  if (record.hold?.unit) record.tries[record.hold.unit] = []
  Object.assign(record, { paused: false, hold: null })
}
