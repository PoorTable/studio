import type { Architecture, Brief, CheckResult, JobKind, Look, LookChange, ModelChoice, Plan, Question, Settings, TaskEvidence, Verdict } from '@studio/project'

export type OpenQuestion = Extract<Question, { done: false }>

/**
 * How one job ended. `failed` counts as an attempt. `unavailable` moves on to the next model.
 * `uncounted` was cut off by the user or a limit, which says nothing about the model.
 */
export type Outcome = 'ok' | 'failed' | 'unavailable' | 'no-sign-in' | 'uncounted'

/** A lesson or guide that a job was given. */
export interface HintUse { id: string; title: string; mayLeave: boolean }

/** A failure of a check that later work fixed, so there may be something to learn. */
export interface Fixed { failed: string; passed: string; problems: string[]; check: string | null; model: ModelChoice }

/** What a user's answer is about, and so what has to be done again. */
export type AskedAbout = 'tests' | 'build' | 'dispute'

/**
 * Everything that can happen to an app. The journal holds one of these per line, and everything
 * Studio knows about an app follows from them. `commit` is always in the project's Git already.
 */
export type Happening =
  // What the user did.
  | { is: 'created'; id: string; idea: string; settings: Settings }
  | { is: 'settings'; settings: Settings }
  | { is: 'answered'; answer: string | null }
  | { is: 'brief-approved'; brief: Brief }
  | { is: 'look-commented'; text: string }
  | { is: 'look-approved'; direction: number }
  | { is: 'helped'; task: string; answer: string }
  | { is: 'change-asked'; text: string }
  | { is: 'paused' }
  | { is: 'continued' }
  // Every job, whatever it was for. `started` is written before the model receives anything.
  | { is: 'started'; job: JobKind; task: string | null; model: ModelChoice; attempt: number }
  | { is: 'tried'; job: JobKind; task: string | null; model: ModelChoice; outcome: Outcome; problems: string[]; draft: string | null; hints: HintUse[]; costUsd: number | null; ms: number }
  // The way to an approved plan.
  | { is: 'asked'; question: OpenQuestion }
  | { is: 'questions-done' }
  | { is: 'brief-written'; brief: Brief }
  | { is: 'prepared'; commit: string; ms: number }
  | { is: 'brief-saved'; commit: string }
  /** Older journals have no `changed`. */
  | { is: 'look-proposed'; look: Look; changed?: LookChange[] }
  | { is: 'look-applied'; brief: Brief; commit: string }
  | { is: 'planned'; architecture: Architecture; plan: Plan; added: string[]; commit: string }
  // One task. Drafts are outside the project's branch until every check has passed.
  /** `words` are the texts of the criteria that the tests were written for, by id. */
  | { is: 'tests-drafted'; task: string; base: string; commit: string; words: Record<string, string> }
  | { is: 'tests-confirmed'; task: string; ms: number }
  | { is: 'tests-refused'; task: string; problems: string[]; ms: number }
  | { is: 'work-drafted'; task: string; base: string; commit: string; dispute: string | null }
  | { is: 'work-refused'; task: string; checks: CheckResult[]; problems: string[]; ms: number }
  | { is: 'task-done'; task: string; evidence: TaskEvidence; commit: string; fixed: Fixed | null; ms: number }
  | { is: 'verdict'; task: string; verdict: Verdict }
  /** The user changed the same files, so the draft has to be made again. */
  | { is: 'dropped'; task: string; what: 'tests' | 'work' }
  | { is: 'stuck'; task: string; about: AskedAbout; question: string; choices: string[] }
  | { is: 'lesson-ended'; saved: string | null; detail: string }
  | { is: 'reported'; commit: string | null; problem: string | null }
  // The project's folder.
  | { is: 'moved'; commit: string }
  | { is: 'adopted'; commit: string }
  /** The part that was finished last has a newer result, or nothing shows that the user's changes work. */
  | { is: 'adopted-checked'; evidence: TaskEvidence | null; commit: string | null; ms: number }
  // Studio can't go on by itself. `unit` is the work that every model gave up on, which starts afresh when the user continues.
  | { is: 'held'; for: 'sign-in' | 'limit' | 'problem'; detail: string; unit: string | null }

export type Event = Happening & { at: string }
