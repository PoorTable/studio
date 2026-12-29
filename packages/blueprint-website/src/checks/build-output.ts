import { stripVTControlCharacters } from 'node:util'
import { short } from './failures.ts'

/** Why the site can't be built, from what Next.js printed. */
export function buildFailures(output: string): string[] {
  const text = stripVTControlCharacters(output)
  // ./.studio/checks-…/site/src/app/page.tsx:3:1
  // Error: Export week doesn't exist in target module
  const found = [...text.matchAll(/^\.\/(?:\.studio\/[^\n]*?\/site\/)?(src\/[^\n]+?):(\d+):\d+\nError: ([^\n]+)\n([^]*?)(?=\n(?:Import traces:|Generated code|\.\/| {4}at )|$(?![^]))/gm)]
    .map(([, file, line, problem, more]) => `${file}:${line} ${problem}${details(more!)}`)
  if (found.length > 0) return [...new Set(found)]
  const [, reason = text] = /Build error occurred\n([^]*)/.exec(text) ?? []
  const said = short(reason.replace(/\n\s+at [^\n]*/g, ''))
  return [said ? `The site can't be built: ${said}` : "The site can't be built, and the build didn't say why."]
}

/** What stands below the lines of code that the build shows. */
function details(more: string): string {
  const text = short(more.split('\n').filter((line) => !/^\s*(?:>\s*)?\d*\s*\|/.test(line)).join('\n'), 300)
  return text ? `. ${text}` : ''
}

/** The browser went on before the answer was there, which happens on every site. */
const LEFT_EARLY = /\baborted\b|ECONNRESET|EPIPE|ResponseAborted|AbortError|The client (?:is|was) closed/i

/** The errors that the running site printed, each once. They tell why a page didn't show what a test looked for. */
export function siteErrors(output: string): string[] {
  return [...new Set([...stripVTControlCharacters(output).matchAll(/^\s*⨯ (\S[^\n]*)/gm)].map(([, error]) => error!).filter((error) => /error/i.test(error) && !LEFT_EARLY.test(error)))].slice(0, 5)
    .map((error) => `The site reported an error while the tests ran: ${error}`)
}
