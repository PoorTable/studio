// What Studio needs besides itself, and how the user gets it on the page. Everything here survives JSON, and no key is ever in it.

/** Something that Studio started for the user. */
export type Work =
  /** `link` is the vendor's own page, for when the browser didn't open by itself. */
  | { is: 'running'; says: string | null; link: string | null }
  /** It goes on in a window of the system, and Studio only sees when it's done. */
  | { is: 'elsewhere'; says: string }
  | { is: 'failed'; problem: string }

/** A program that Studio needs. */
export interface Need {
  /** `browser`, `git`, or the program that runs a model. */
  id: string
  name: string
  /** What Studio uses it for. */
  purpose: string
  vendor: string
  isReady: boolean
  /** Exactly what a click runs. Null when the user has to get it themselves, as `advice` says. */
  command: string | null
  /** The packages with their versions, and where they go. */
  details: string | null
  size: string | null
  advice: string | null
  work: Work | null
}

/** `until-quit`: this computer has no safe place for it. `locked`: it's there, but the system doesn't open it. */
export type KeyState = 'saved' | 'until-quit' | 'locked'

export type TestKind = 'fit' | 'escape'

export interface TestRun {
  isRunning: boolean
  steps: { name: string; passed: boolean; detail: string }[]
  /** How it ended, in words for the user. Null until then. */
  verdict: { isGood: boolean; text: string } | null
  costUsd: number | null
}

export interface ModelSetup {
  model: string
  /** The id of the program that runs it. */
  need: string
  /** Null for a model that needs none. */
  key: {
    state: KeyState | null
    /** Set for Studio from outside, by someone who works with a terminal. */
    isInVariable: boolean
    variable: string
    page: string
  } | null
  /** Null when there's no plan to sign in with. */
  plan: { isIn: boolean; work: Work | null } | null
  /** Models that run on this computer now. Null for a cloud model. */
  local: { isRunning: boolean; names: string[]; pages: { name: string; address: string }[] } | null
  tests: Record<TestKind, TestRun | null>
}

export interface SetupState { needs: Need[]; models: ModelSetup[] }

export type SetupAction =
  | { do: 'install'; need: string }
  | { do: 'sign-in'; model: string }
  | { do: 'test'; model: string; test: TestKind; localModel: string | null }
  | { do: 'stop'; what: 'install' | 'sign-in' | 'test'; of: string }

/** Starts nothing by itself. */
export interface Setup {
  state(): Promise<SetupState>
  /** Returns once it has started. How it goes is in `state`. */
  act(action: SetupAction): Promise<void>
  close(): Promise<void>
}
