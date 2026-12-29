// What Studio's window and its engine tell each other, over the engine process's own channel.

/** Where an app lies, and what of it may open in a window. */
export interface AppPlace {
  id: string
  name: string
  folder: string
  /** The port of its preview, if one is running. */
  site: number | null
}

export type ToEngine = { do: 'stop' } | { do: 'list-apps'; ask: number }

export type ToWindow =
  /** The newest one-time address of the page. */
  | { is: 'address'; url: string }
  | { is: 'apps'; ask: number; apps: AppPlace[] }
  /** Why the engine ends, in words for the user. */
  | { is: 'problem'; text: string }
