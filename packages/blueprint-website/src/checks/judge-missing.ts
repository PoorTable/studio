import type { ReadTest } from '../../inside/read-tests.ts'
import { WIDTH_OF, type BrowserTest } from '../../inside/results.ts'
import type { Ran } from './browser.ts'
import { short } from './failures.ts'

/** Errors of the test itself, and not of a site that lacks something. */
const BROKEN = /^(?:TypeError|ReferenceError|SyntaxError|RangeError)\b|is not a valid selector|Unexpected token|Unknown engine|Unsupported token/

/** Why these tests can't be used: they have to run, and to fail because nothing is built yet. */
export function judgeMissing(tests: ReadTest[], { result, timedOut, output }: Pick<Ran, 'result' | 'timedOut' | 'output'>): string[] {
  if (timedOut) return ["The tests didn't finish in time."]
  if (!result) return [`The tests ended without a result. They printed: ${short(output.slice(-400)) || 'nothing'}`]
  const problems = result.errors.map(({ file, line, text }) => (file ? `${file}:${line ?? 1} ${text}` : text))
  return [...problems, ...tests.flatMap((test) => {
    const place = `${test.file}:${test.line} "${test.title}"`
    const runs = Object.keys(WIDTH_OF).map((project) => result.tests.filter((each) => each.project === project && each.file === test.file && each.title === test.title))
    if (runs.some((each) => each.length !== 1)) return problems.length > 0 ? [] : [`${place} didn't run once at each width.`]
    const all = runs.flat()
    const broken = all.flatMap(({ failures }) => failures).find(({ text }) => BROKEN.test(text))
    if (broken) return [`${test.file}:${broken.line ?? test.line} "${test.title}" can't work: ${broken.text}`]
    const odd = all.find(({ status }) => !['passed', 'failed', 'timedOut'].includes(status))
    if (odd) return [`${place} ended as ${odd.status}. It has to run to its end.`]
    return all.some(failsProperly) ? [] : [`${place} passes already, although nothing is built yet. Look for something that is only there when the criterion is true.`]
  })]
}

const failsProperly = ({ status, wantsStatus }: BrowserTest) => status !== 'passed' && wantsStatus === 'passed'
