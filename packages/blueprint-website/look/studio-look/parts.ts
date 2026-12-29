/** The parts of a key screen, as `ScreenPart` in Studio describes them. */
export type ScreenPart =
  | { part: 'header'; links: string[] }
  | { part: 'hero'; title: string; text: string; button?: string }
  | { part: 'cards'; items: { title: string; text: string }[] }
  | { part: 'list'; title: string; items: { title: string; note?: string; done?: boolean }[] }
  | { part: 'form'; title: string; fields: string[]; button: string }
  | { part: 'text'; title: string; text: string }
  | { part: 'footer'; text: string }
