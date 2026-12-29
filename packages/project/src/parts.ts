// What the engine expects from the other parts. It knows no agent, model or website framework by name.
import type { Brief } from './brief.ts'
import type { CheckName, CheckResult, CriterionResult } from './evidence.ts'
import type { Direction, Look } from './look.ts'
import type { Plan, Task } from './plan.ts'

/** Something running that the user's browser can open. Always confined. */
export interface RunningSite {
  /** Such as `http://127.0.0.1:51234`, without a slash at the end. */
  url: string
  /** Settles when it ends for any reason, with the last lines it printed. */
  ended: Promise<string>
  stop(): Promise<void>
}

/** Knows one kind of product. */
export interface Blueprint {
  id: string
  label: string
  /** Fonts that come with it, so a look can only pick from these. */
  fonts: { name: string; use: string }[]
  /** The shared components, for the packets: `Button`, and how to use it in one or two lines. */
  components(folder: string): Promise<{ name: string; use: string }[]>
  guides: Guide[]
  /** Fills an empty folder with the starter project. No Git and no installed packages yet. */
  create(folder: string, name: string): Promise<void>
  /** Installs what `package-lock.json` lists. Runs no scripts from the packages. The only step that needs the internet. */
  install(folder: string, signal?: AbortSignal): Promise<void>
  /** Problems with the colors and fonts of a direction, such as too little contrast. Empty when it can be used. */
  lookProblems(direction: Direction): string[]
  /** Writes `studio/design/` and what the components read from it. */
  applyLook(folder: string, direction: Direction): Promise<void>
  /** Adds one page for each direction to a throwaway copy, made from the real components, and returns their paths. */
  addLookPages(copy: string, look: Look): Promise<string[]>
  /** `dev` shows changes as they're made. `built` is what the checks use. */
  serve(folder: string, mode: 'dev' | 'built', signal?: AbortSignal): Promise<RunningSite>
  /** Rules for whoever builds here, for the packets and `AGENTS.md`. */
  rules: string
  checks: Checks
}

export interface CheckRequest {
  /** A copy of the project that no agent can reach. */
  copy: string
  /** The commit that the task started from. */
  base: string
  task: Task
  plan: Plan
  brief: Brief
  /** Where screenshots and recordings go. */
  evidence: string
  /** Earlier tasks whose appearance must not change. */
  finished: string[]
  /** Finished criteria of the whole project that need their test still, whatever the task is about. */
  tested: string[]
}

export interface Checks {
  /** Runs the checks cheapest first and stops after the first that fails. Never throws because of the project's code. */
  run(request: CheckRequest, onResult?: (result: CheckResult) => void, signal?: AbortSignal): Promise<{ checks: CheckResult[]; criteria: CriterionResult[] }>
  /**
   * Confirms that new acceptance tests can run, cover every criterion of the task and fail, because nothing is built yet.
   * `passing` has the criteria whose tests pass already, and is only there when nothing else is wrong.
   */
  confirmFailing(request: CheckRequest, signal?: AbortSignal): Promise<{ ok: boolean; problems: string[]; passing?: string[] }>
  /** Where the acceptance tests of a requirement go, such as `tests/acceptance/R1.spec.ts`. */
  testFile(requirement: string): string
  /** A file of acceptance tests without those of these criteria. Null when they can't be cut out without leaving something behind. */
  withoutTests(text: string, criteria: string[]): string | null
  names: readonly CheckName[]
  /** What this computer lacks for the checks and how to get it, in words for the user, or null. */
  missing(): string | null
}

export type JobKind = 'questions' | 'brief' | 'look' | 'plan' | 'tests' | 'build' | 'lesson' | 'dispute'

/** A short piece about one library version. Comes with the blueprint. */
export interface Guide {
  id: string
  title: string
  text: string
  library: string
  /** The major version it's about. */
  major: number
  source: string
}

/** Something that may help a job. Never a rule. */
export interface Hint {
  id: string
  kind: 'lesson' | 'guide'
  title: string
  text: string
  /**
   * Whether the title may be written where a cloud model can read it later, such as the committed
   * evidence of an app. False for lessons from a "local only" app.
   */
  mayLeave: boolean
}

export interface Lesson {
  id: string
  title: string
  text: string
  /** The app it came from, for good, or null when it's for everyone: `app: everyone` in its file. */
  app: string | null
  job: JobKind
  check: CheckName | null
  model: string | null
  /** Major versions by library name, such as `{ next: 16 }`. */
  libraries: Record<string, number>
  at: string
  given: number
  passed: number
}

export interface Search {
  app: string
  job: JobKind
  /** The requirement, or the exact failure before another attempt. */
  text: string
  libraries: Record<string, number>
  /** Whether the model that gets the result is in the cloud. */
  cloud: boolean
  maxCharacters: number
}

export interface Knowledge {
  /** At most three, best first, and none when nothing fits. Never throws: a broken store means no hints. */
  find(search: Search): Hint[]
  /** The saved lessons most like this text, so that the agent can say that one of them covers it. */
  closest(text: string, app: string): Lesson[]
  /** Counts how a job went that was given these hints. */
  used(hints: string[], passed: boolean): void
  save(draft: Pick<Lesson, 'title' | 'text'>, facts: Omit<Lesson, 'id' | 'title' | 'text' | 'at' | 'given' | 'passed'>, forbidden: string[]): { saved: Lesson } | { refused: string }
  /** Also writes the switches of the apps into their lessons, so call it after a switch changed. */
  list(): Lesson[]
  edit(id: string, changes: Pick<Lesson, 'title' | 'text'>): { saved: Lesson } | { refused: string }
  remove(id: string): void
  /** Set when the search index couldn't be used, in words for the user. */
  problem(): string | null
}

/**
 * The two switches of an app that decide who gets its lessons. Undefined when the app is gone. A lesson
 * then goes where the switches last written into its file allow, and nowhere if none were.
 */
export type LessonSwitches = (app: string) => { localOnly: boolean; shareLessons: boolean } | undefined
