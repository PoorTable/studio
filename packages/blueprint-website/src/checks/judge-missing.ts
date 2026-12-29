import type { ReadTest } from '../../inside/read-tests.ts'
import type { Ran } from './browser.ts'
import { short } from './failures.ts'

/** Errors of the test itself, and not of a site that lacks something. */
const BROKEN = /^(?:TypeError|ReferenceError|SyntaxError|RangeError)\b|is not a valid selector|Unexpected token|Unknown engine|Unsupported token/

/**
 * Why these tests can't be used: they have to run, and to fail because nothing is built yet. There is one
 * run for each width, and a test is in the second one only if it passed in the first.
 */
export function judgeMissing(tests: ReadTest[], runs: Pick<Ran, 'result' | 'timedOut' | 'output'>[]): string[] {
  for (const { result, timedOut, output } of runs) {
    if (timedOut) return ["The tests didn't finish in time."]
    if (!result) return [`The tests ended without a result. They printed: ${short(output.slice(-400)) || 'nothing'}`]
  }
  const errors = runs.flatMap(({ result }) => result!.errors).map(({ file, line, text }) => (file ? `${file}:${line ?? 1} ${text}` : text))
  if (errors.length > 0) return errors
  return tests.flatMap((test) => {
    const place = `${test.file}:${test.line} "${test.title}"`
    const [narrow = [], wide = []] = runs.map(({ result }) => result!.tests.filter((each) => each.file === test.file && each.title === test.title))
    const all = [...narrow, ...wide]
    const broken = all.flatMap(({ failures }) => failures).find(({ text }) => BROKEN.test(text))
    if (broken) return [`${test.file}:${broken.line ?? test.line} "${test.title}" can't work: ${broken.text}`]
    const last = all.at(-1)
    if (!last || narrow.length !== 1 || wide.length !== (narrow[0]!.status === 'passed' ? 1 : 0)) return [`${place} didn't run as often as it should.`]
    if (last.status === 'passed') return [`${place} passes already, although nothing is built yet. Look for something that is only there when the criterion is true.`]
    return ['failed', 'timedOut'].includes(last.status) && last.wantsStatus === 'passed' ? [] : [`${place} ended as ${last.status}. It has to run to its end, and must not be marked as one that fails.`]
  })
}
