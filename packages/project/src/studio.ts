// What the page and the command line see. Everything here survives JSON.
import type { Brief, Question } from './brief.ts'
import type { CheckResult, TaskEvidence } from './evidence.ts'
import type { LookChange } from './contrast.ts'
import type { Look } from './look.ts'
import type { Lesson } from './parts.ts'

export const STAGES = ['questions', 'design', 'planning', 'tests', 'building'] as const
export type Stage = (typeof STAGES)[number]

/** How often one model may try to build a part, at most. */
export const MOST_TRIES = 10

export interface ModelChoice {
  /** `claude`, `chatgpt`, `deepseek` or `local`. */
  model: string
  /** For `local`, such as `qwen3:8b` or `lmstudio/qwen3-8b`. */
  localModel: string | null
  /** Names of variables to pass on, never their values. */
  passEnv: string[]
}

export interface Settings {
  /** Tried in this order at each stage. */
  models: Record<Stage, ModelChoice[]>
  localOnly: boolean
  shareLessons: boolean
  /** Null means no limit. */
  limits: { costUsd: number | null; minutes: number | null; attempts: number }
}

/** What the user has to do before Studio can go on. */
export type Waiting =
  | { for: 'answer'; question: Extract<Question, { done: false }>; number: number; atMost: number }
  | { for: 'brief' }
  | { for: 'look' }
  | {
    for: 'help'; task: string; question: string; choices: string[]
    /** What goes out of the brief when the user leaves this part out, and the other parts that go with it because they need it. Null when nothing would be left. */
    leaveOut: { criteria: string[]; parts: string[] } | null
    /** Criteria whose tests pass although nothing is built for them. The user may say that they work already. Empty when that isn't what is in the way. */
    worksAlready: string[]
  }
  /** `no-cost`: there is a cost limit, and a model doesn't say what it costs. */
  | { for: 'sign-in' | 'limit' | 'no-cost' | 'problem'; detail: string }

export interface TaskState {
  id: string
  title: string
  status: 'waiting' | 'testing' | 'building' | 'checking' | 'done' | 'stuck'
  attempt: number
  model: string | null
  /** From the latest attempt. */
  checks: CheckResult[]
  evidence: TaskEvidence | null
}

export interface Message { from: 'studio' | 'user'; text: string; at: string }

export interface AppSummary {
  id: string
  name: string
  step: 'questions' | 'brief' | 'look' | 'building' | 'done'
  running: boolean
  needsYou: boolean
  /** The project isn't what was checked, so an app that is done must not be shown as done. */
  changed: boolean
}

export interface AppState extends AppSummary {
  idea: string
  folder: string
  settings: Settings
  /** Companies that have received or will receive parts of this app. Empty when everything stays here. */
  sentTo: string[]
  waiting: Waiting | null
  /** What Studio is doing now, in a few words. */
  doing: string | null
  conversation: Message[]
  brief: Brief | null
  /**
   * `pages` has a full address for each direction, such as `http://127.0.0.1:51234/look/1`.
   * `changed` are the colors that Studio moved so that text is easy to read. The proposal has the new ones.
   */
  look: { proposal: Look; changed: LookChange[]; pages: string[]; approved: number | null } | null
  tasks: TaskState[]
  /** Null while nothing can be shown. */
  preview: string | null
  /** Null when no agent reported a cost. */
  costUsd: number | null
  minutes: number
}

export type Action =
  | { do: 'answer'; answer: string | null }
  | { do: 'approve-brief'; brief: Brief }
  | { do: 'comment-look'; text: string }
  | { do: 'approve-look'; direction: number }
  | { do: 'help'; answer: string }
  /** Takes a stuck part, and what needs it, out of the brief. */
  | { do: 'leave-out'; task: string }
  /** Lets tests count that were never seen failing. */
  | { do: 'works-already'; task: string }
  | { do: 'change'; text: string }
  /** Checks an app that was changed after it was done. */
  | { do: 'check' }
  | { do: 'pause' }
  | { do: 'continue' }
  | { do: 'settings'; settings: Settings }

export interface ModelInfo {
  id: string
  label: string
  company: string | null
  /** Null when it's ready, or what is missing in words for the user. */
  problem: string | null
  suggestedEnv: string | null
  /** Stages it suits according to its last fit test, or null when it had none. */
  suits: Stage[] | null
  /** What else that test found, in words for the user, such as a context that's too small for building. */
  notes?: string[]
  /** For a model on this computer: the one that this test was for, such as `qwen3:8b`. */
  localModel?: string | null
}

/** An action that doesn't fit the app's state, or can't work. The message is for the user. */
export class ActionError extends Error {
  override readonly name = 'ActionError'
}

export interface Studio {
  apps(): AppSummary[]
  app(id: string): AppState | undefined
  models(): Promise<ModelInfo[]>
  defaults(): Settings
  setDefaults(settings: Settings): Promise<void>
  /** Starts a new app and returns its id. Its settings count from the first job on; without any, it gets the defaults. */
  create(idea: string, settings?: Settings): Promise<string>
  act(id: string, action: Action): Promise<void>
  lessons(): { lessons: Lesson[]; problem: string | null }
  editLesson(id: string, changes: Pick<Lesson, 'title' | 'text'>): void
  removeLesson(id: string): void
  /** Calls back with the id of an app whenever its state changes. Returns a function that stops this. */
  onChange(listener: (id: string) => void): () => void
  /** Stops every job and site. Apps go on from there next time. */
  close(): Promise<void>
}
