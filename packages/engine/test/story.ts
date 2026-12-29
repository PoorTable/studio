import type { ModelChoice, TaskEvidence } from '@studio/project'
import type { Event, Happening } from '../src/events.ts'
import { architecture, brief, look, passed, plan, screenshots, settings, wordsFor } from './samples.ts'

export const red: ModelChoice = { model: 'red', localModel: null, passEnv: [] }
export const home: ModelChoice = { model: 'local', localModel: 'tiny', passEnv: [] }
export const isCloud = ({ model }: ModelChoice) => model !== 'local'

export const at = (happening: Happening): Event => ({ ...happening, at: '2026-12-29T10:00:00.000Z' })
export const started = (job: 'tests' | 'build' | 'lesson' | 'questions' | 'dispute' | 'look' | 'plan' | 'brief', task: string | null = null, model = red, attempt = 1): Happening =>
  ({ is: 'started', job, task, model, attempt })
export const tried = (job: 'tests' | 'build' | 'lesson' | 'questions' | 'dispute' | 'look' | 'plan' | 'brief', task: string | null = null, changes: Partial<Extract<Happening, { is: 'tried' }>> = {}): Happening =>
  ({ is: 'tried', job, task, model: red, outcome: 'ok', problems: [], draft: null, hints: [], costUsd: null, ms: 1000, ...changes })

export const evidence = (task: string, criteria: string[], changes: Partial<TaskEvidence> = {}): TaskEvidence => ({
  task, title: '', module: 'part-1', checks: passed(), builtBy: { model: 'red', agentModel: null, attempts: 1 }, costUsd: null, hints: [],
  finishedAt: `2026-12-29T10:00:00.${task.slice(1).padStart(3, '0')}Z`,
  criteria: criteria.map((id) => ({ id, outcome: 'passed', tests: [`${id}: it works`], screenshots: screenshots(id), recording: null })), words: wordsFor(criteria), ...changes,
})

/** A complete first version with two tasks, one event at a time. */
export const story: Happening[] = [
  { is: 'created', id: 'app', idea: 'a habit tracker', settings: settings() },
  started('questions'), tried('questions'),
  { is: 'asked', question: { done: false, topic: 'audience', question: 'Who is it for?', choices: [], suggestion: 'Two people' } },
  { is: 'answered', answer: null },
  started('questions'), tried('questions'), { is: 'questions-done' },
  started('brief'), tried('brief'), { is: 'brief-written', brief: brief() },
  { is: 'prepared', commit: 'c1', ms: 1 }, { is: 'moved', commit: 'c1' },
  { is: 'brief-approved', brief: brief() }, { is: 'brief-saved', commit: 'c2' }, { is: 'moved', commit: 'c2' },
  started('look'), tried('look'), { is: 'look-proposed', look: look() },
  { is: 'look-approved', direction: 1 }, { is: 'look-applied', brief: brief(undefined, { name: 'Twosome' }), commit: 'c3' }, { is: 'moved', commit: 'c3' },
  started('plan'), tried('plan'), { is: 'planned', architecture: architecture(), plan: plan(), added: ['T1', 'T2'], commit: 'c4' }, { is: 'moved', commit: 'c4' },
  started('tests', 'T1'), tried('tests', 'T1'), { is: 'tests-drafted', task: 'T1', base: 'c4', commit: 't1', words: wordsFor(['R1.1']) }, { is: 'tests-confirmed', task: 'T1', ms: 1 },
  started('build', 'T1'), tried('build', 'T1', { draft: 'w1' }), { is: 'work-drafted', task: 'T1', base: 'c4', commit: 'w1', dispute: null },
  { is: 'task-done', task: 'T1', evidence: evidence('T1', ['R1.1']), commit: 'c5', fixed: null, ms: 1 }, { is: 'moved', commit: 'c5' },
  started('tests', 'T2'), tried('tests', 'T2'), { is: 'tests-drafted', task: 'T2', base: 'c5', commit: 't2', words: wordsFor(['R2.1']) }, { is: 'tests-confirmed', task: 'T2', ms: 1 },
  started('build', 'T2'), tried('build', 'T2', { draft: 'w2' }), { is: 'work-drafted', task: 'T2', base: 'c5', commit: 'w2', dispute: null },
  { is: 'task-done', task: 'T2', evidence: evidence('T2', ['R2.1']), commit: 'c6', fixed: null, ms: 1 }, { is: 'moved', commit: 'c6' },
  { is: 'reported', commit: 'c7', problem: null }, { is: 'moved', commit: 'c7' },
]

/** The story up to and without the first event like `is` (for `task`). */
export function until(is: Happening['is'], task?: string): Happening[] {
  const index = story.findIndex((each) => each.is === is && (task === undefined || ('task' in each && each.task === task)))
  if (index === -1) throw new Error(`The story has no ${is}.`)
  return story.slice(0, index)
}
