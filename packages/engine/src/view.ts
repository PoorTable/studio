import type { AppState, AppSummary, CheckResult, TaskState, Waiting } from '@studio/project'
import type { Event } from './events.ts'
import { isDone, isLookOpen, MOST_QUESTIONS, nextStep, type IsCloud, type Step } from './next.ts'
import { nameOf } from './policy.ts'
import { leaving } from './leaving.ts'
import { passingOf, recordOf, type AppRecord, type TaskRecord } from './record.ts'
import { needsTests } from './rules.ts'

/** What isn't in the journal, because it ends when Studio does. */
export interface Now {
  folder: string
  /** The step that runs, if this app has its turn. */
  step: Step | null
  since: number | null
  checks: CheckResult[]
  preview: string | null
  lookPages: string[]
  /** Set when Studio can't use the app at all. */
  broken: string | null
  /** The project's folder holds something else than what Studio checked last. */
  changed: boolean
}

export interface Around {
  isCloud: IsCloud
  /** Who receives what a model is given. */
  companyOf(model: string): string
  now: number
}

/** The state of an app, from nothing but its journal and what is running. */
export function stateOf(events: Event[], now: Now, around: Around): AppState {
  return view(recordOf(events), now, around)
}

export function view(record: AppRecord, now: Now, around: Around): AppState {
  const waiting = waitingFor(record, now)
  const elapsed = now.since === null ? 0 : Math.max(0, around.now - now.since)
  return {
    ...summary(record, now, around, waiting),
    idea: record.idea,
    folder: now.folder,
    settings: record.settings,
    sentTo: sentTo(record, around),
    waiting,
    doing: !isRunning(record, now, around) ? null : now.step ? doing(now.step, record) : 'Waiting for its turn',
    conversation: record.messages,
    brief: record.briefApproved ? record.brief : record.written ?? record.brief,
    look: record.look && { proposal: record.look.proposal, changed: record.look.changed, approved: record.look.approved, pages: isLookOpen(record) ? now.lookPages : [] },
    tasks: record.tasks.map((task) => taskState(task, record, now)),
    preview: now.preview,
    costUsd: record.costUsd,
    minutes: Math.floor((record.ms + elapsed) / 60_000),
  }
}

export function summary(record: AppRecord, now: Now, around: Around, waiting = waitingFor(record, now)): AppSummary {
  const { brief, idea } = record
  return {
    id: record.id,
    name: brief?.name ?? record.written?.name ?? (idea.length > 40 ? `${idea.slice(0, 40).trimEnd()}…` : idea),
    step: stepOf(record),
    running: isRunning(record, now, around),
    needsYou: waiting !== null,
    changed: now.changed && isDone(record),
  }
}

export function stepOf(record: AppRecord): AppSummary['step'] {
  if (isDone(record)) return 'done'
  if (!record.written) return 'questions'
  if (!record.briefApproved) return 'brief'
  return record.lookWanted && (record.request === null || record.planned) ? 'look' : 'building'
}

function isRunning(record: AppRecord, { step, broken }: Now, { isCloud }: Around): boolean {
  return broken === null && !record.paused && !record.hold && !isDone(record) && (step !== null || nextStep(record, isCloud) !== null)
}

export function waitingFor(record: AppRecord, now: Pick<Now, 'broken'>): Waiting | null {
  if (now.broken) return { for: 'problem', detail: now.broken }
  if (record.hold) return { for: record.hold.for, detail: record.hold.detail }
  const last = record.questions.at(-1)
  if (last?.open) return { for: 'answer', question: last.question, number: record.questions.length, atMost: MOST_QUESTIONS }
  if (record.written && !record.briefApproved) return { for: 'brief' }
  if (isLookOpen(record) && record.look!.approved === null && record.comments.length === 0) return { for: 'look' }
  const stuck = record.tasks.find((task) => task.stuck)
  return stuck ? helpWith(record, stuck) : null
}

function helpWith(record: AppRecord, own: TaskRecord): Waiting {
  const { task, stuck } = own
  const [left, passing] = [leaving(record, task.id), passingOf(own) ?? []]
  return {
    for: 'help', task: task.id, question: stuck!.question, choices: stuck!.choices,
    leaveOut: left && { criteria: left.criteria, parts: left.tasks.filter((each) => each.task.id !== task.id).map((each) => each.task.title) },
    worksAlready: record.brief!.requirements.flatMap(({ criteria }) => criteria).filter(({ id }) => passing.includes(id)).map(({ text }) => text),
  }
}

function taskState(record: TaskRecord, { brief, current, job }: AppRecord, now: Now): TaskState {
  const { task, evidence, stuck, work, tests, testsConfirmed, model, attempt } = record
  const isChecking = now.step?.do === 'check-work' && now.step.task === task.id
  const isCurrent = current === task.id
  const status = (): TaskState['status'] => {
    if (evidence) return 'done'
    if (stuck) return 'stuck'
    if (work) return 'checking'
    if (job?.task === task.id) return job.job === 'build' ? 'building' : 'testing'
    if (!isCurrent) return 'waiting'
    return (tests && testsConfirmed) || !needsTests(brief!, task) ? 'building' : 'testing'
  }
  return { id: task.id, title: task.title, status: status(), attempt, model: model && nameOf(model), checks: isChecking ? now.checks : record.checks, evidence }
}

/** Everyone who has received something, and everyone who may still. */
function sentTo({ asked, settings }: AppRecord, { isCloud, companyOf }: Around): string[] {
  const coming = settings.localOnly ? [] : Object.values(settings.models).flat()
  return [...new Set([...asked, ...coming].filter(isCloud).map(({ model }) => companyOf(model)))]
}

function doing(step: Step, record: AppRecord): string | null {
  const own = 'task' in step && step.task !== null ? record.tasks.find(({ task }) => task.id === step.task) : null
  if (own === undefined) return null // The user took the part out, and what runs for it is about to stop.
  const title = own ? `“${own.task.title}”` : ''
  switch (step.do) {
    case 'job': {
      const what = {
        questions: 'Looking for what the idea leaves open', brief: 'Writing the brief', look: 'Designing looks', plan: 'Planning the parts',
        tests: `Writing the tests for ${title}`, build: `Building ${title}`, dispute: `Comparing a test of ${title} with the brief`, lesson: `Writing down what ${title} taught`,
      }[step.job]
      return `${what} with ${nameOf(step.model)}${step.attempt > 1 ? `, try ${step.attempt}` : ''}`
    }
    case 'prepare': return 'Setting up the project'
    case 'save': case 'save-brief': return 'Saving'
    case 'apply-look': return 'Putting the look into the project'
    case 'confirm-tests': return `Trying out the tests for ${title}`
    case 'check-work': return `Checking ${title}`
    case 'check-changes': return 'Checking your changes'
    case 'report': return 'Writing the report'
    case 'note': return null
  }
}
