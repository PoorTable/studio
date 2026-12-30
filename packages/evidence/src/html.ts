/** Markup that Studio wrote itself. Everything else that goes into `html` is shown as text. */
export class Markup {
  readonly source: string
  constructor(source: string) {
    this.source = source
  }
}

export type Part = Markup | string | number | null | undefined | false | Part[]

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
// Control characters, and the ones that reorder or hide the text around them.
const UNSEEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g

function render(part: Part): string {
  if (part instanceof Markup) return part.source
  if (Array.isArray(part)) return part.map(render).join('')
  if (part === null || part === undefined || part === false) return ''
  return String(part).replace(UNSEEN, '\uFFFD').replace(/[&<>"]/g, (each) => ENTITIES[each]!)
}

/** Values are escaped. Attributes must be written in double quotes. */
export function html(strings: TemplateStringsArray, ...values: Part[]): Markup {
  return new Markup(strings.reduce((all, text, i) => all + render(values[i - 1]) + text))
}

/** A relative address for a file in the same folder, whatever its name is. */
export const address = (file: string) => `./${file.toWellFormed().split('/').map(encodeURIComponent).join('/')}`
