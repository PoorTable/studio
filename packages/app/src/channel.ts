// What Studio's window and its engine tell each other, over the engine process's own channel.

/** Where an app lies, and what of it may open in a window. */
export interface AppPlace {
  id: string
  name: string
  folder: string
  /** The port of its preview, if one is running. */
  site: number | null
}

/** The models whose agents take a key, by the name of the model. The window's part knows no agent, so a test compares them. */
export const KEY_MODELS = ['claude', 'chatgpt', 'deepseek']

/** The user's keys by model. `key` is null when the system doesn't open it. They go to the engine and never come back. */
export type SavedKeys = Record<string, { key: string | null; state: 'saved' | 'until-quit' | 'locked' }>

export type ToEngine =
  | { do: 'stop' }
  | { do: 'list-apps'; ask: number }
  /** Always the first message, and again with each change. */
  | { do: 'use-keys'; ask: number; keys: SavedKeys }

export type ToWindow =
  /** The newest one-time address of the page. */
  | { is: 'address'; url: string }
  | { is: 'apps'; ask: number; apps: AppPlace[] }
  | { is: 'keys-used'; ask: number }
  /** Why the engine ends, in words for the user. */
  | { is: 'problem'; text: string }
