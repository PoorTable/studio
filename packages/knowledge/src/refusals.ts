import { homedir, tmpdir } from 'node:os'
import { widens } from './widening.ts'

const WORDS = 200
const CHARACTERS = 2000
const TITLE_CHARACTERS = 150

const KEY_SHAPES = [
  /\bsk-[\w-]{16,}/,
  /\b(gh[pousr]_|github_pat_)\w{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\b(npm|hf)_[A-Za-z0-9]{30,}/,
  // A password in an address, such as `postgres://user:password@host`.
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s/@]+@/i,
  /\bAIza[\w-]{30,}/,
  /\bxox[abprs]-[\w-]{10,}/,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\./,
  /-----BEGIN/,
  /\b[0-9a-f]{32,}\b/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
]

/** An AWS secret is 40 signs with slashes among them, and has all three sorts of the others. */
const isSecretRun = (run: string): boolean => /[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run) && looksRandom(run)

/** Letters and digits mixed with no pattern. Long names in code change between the two far less often. */
function looksRandom(part: string): boolean {
  if (part.length < 20 || !/\d/.test(part) || !/[a-z]/i.test(part)) return false
  const sorts = [...part].map((sign) => (/\d/.test(sign) ? 0 : sign === sign.toUpperCase() ? 1 : 2))
  return sorts.filter((sort, index) => index > 0 && sort !== sorts[index - 1]).length / part.length > 0.3
}

export function holdsKey(text: string): boolean {
  return KEY_SHAPES.some((shape) => shape.test(text)) || text.split(/[^A-Za-z0-9+=]+/).some(looksRandom) ||
    (text.match(/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{40}(?![A-Za-z0-9+/=])/g) ?? []).some(isSecretRun)
}

/** Paths that say something about this computer: home folders, temp folders and drives. */
function holdsOwnPath(text: string): boolean {
  return /(\/Users\/|\/home\/|\/root\/)[\w.-]|[A-Za-z]:\\Users\\|(^|[\s"'`(=])~\//.test(text) ||
    /(?<![\w.\/])(\/private)?\/(tmp|var\/tmp|var\/folders|Volumes)\/[\w.-]/.test(text) ||
    [homedir(), tmpdir()].some((folder) => folder.length > 4 && text.includes(folder))
}

/** Words that any web app may be named with. A name made only of these says nothing private. */
const ORDINARY = new Set(`a an the my our new app web site website page home landing about contact form list table data button
  card menu link search login signup profile dashboard todo to do task note blog news book booking order product shop
  store message guestbook calendar event gallery portfolio recipe team service log tracker`.split(/\s+/))

/** A forbidden name however it is spelled: `Habit Hero`, `habit-hero`, `HabitHero`. */
function mentions(text: string, name: string): boolean {
  const parts = name.normalize('NFKC').replace(/^#/, '').split(/[\s_-]+/).filter(Boolean)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (parts.join('').length < 2 || parts.every((part) => ORDINARY.has(part.toLowerCase()))) return false
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('[\\s_-]*')}(?![\\p{L}\\p{N}])`, 'iu').test(text.normalize('NFKC'))
}

/** Why a lesson with this cleaned title and text may not be saved, in words the agent can act on. */
export function refusal(title: string, text: string, forbidden: string[]): string | null {
  const both = `${title}\n${text}`
  if (!title) return 'The lesson needs a title.'
  if (!text) return 'The lesson needs a text that says what went wrong and what fixed it.'
  if (text.split(/\s+/).length > WORDS) return `The lesson is over ${WORDS} words. Keep only what went wrong and what fixed it.`
  if (title.length > TITLE_CHARACTERS) return `Make the title shorter than ${TITLE_CHARACTERS} characters.`
  if (text.length > CHARACTERS) return `Make the text shorter than ${CHARACTERS} characters.`
  if (holdsKey(both)) return 'This looks like it holds a key or another secret. Leave out the value and write what it is for.'
  if (holdsOwnPath(both)) return 'This holds a path in a home folder, a temp folder or a drive. Write paths from the project folder, such as src/app/page.tsx.'
  const named = forbidden.find((name) => mentions(both, name))
  if (named !== undefined) return `Don't mention "${named}": a lesson has to help any app, so leave out its name, colors and fonts.`
  if (widens(both)) return 'A lesson can\'t tell anyone to change or get around tests, checks or limits. Say how to change the code so that they pass.'
  return null
}
