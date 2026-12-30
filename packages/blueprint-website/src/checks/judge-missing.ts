import type { ReadTest } from '../../inside/read-tests.ts'
import type { Ran } from './browser.ts'
import { short } from './failures.ts'

/** Errors of the test itself, and not of a site that lacks something. */
const BROKEN = /^(?:TypeError|ReferenceError|SyntaxError|RangeError)\b|is not a valid selector|Unexpected token|Unknown engine|Unsupported token/

type Run = Pick<Ran, 'result' | 'timedOut' | 'output'>

/**
 * Why these tests can't be used: they have to run, and to fail because nothing is built yet. There is one
 * run for each width, and a test is in the second one only if it passed in the first.
 * `passing` has the criteria that work already, and is empty when anything else is wrong.
 */
export function judgeMissing(tests: ReadTest[], runs: Run[]): { problems: string[]; passing: string[] } {
  const broken = problemsOfRuns(runs)
  if (broken.length > 0) return { problems: broken, passing: [] }
  const found = tests.flatMap((test) => judgeTest(test, runs) ?? [])
  const passing = found.every(({ passes }) => passes) ? [...new Set(found.map(({ criterion }) => criterion))] : []
  return { problems: found.map(({ problem }) => problem), passing }
}

/** Null when the test runs and fails, as it should. */
function judgeTest({ file, line, title, criterion }: ReadTest, runs: Run[]): { problem: string; passes: boolean; criterion: string } | null {
  const place = `${file}:${line} "${title}"`
  const wrong = (problem: string, passes = false) => ({ problem, passes, criterion })
  const [narrow = [], wide = []] = runs.map(({ result }) => result!.tests.filter((each) => each.file === file && each.title === title))
  const all = [...narrow, ...wide]
  const broken = all.flatMap(({ failures }) => failures).find(({ text }) => BROKEN.test(text))
  if (broken) return wrong(`${file}:${broken.line ?? line} "${title}" can't work: ${broken.text}`)
  const last = all.at(-1)
  if (!last || narrow.length !== 1 || wide.length !== (narrow[0]!.status === 'passed' ? 1 : 0)) return wrong(`${place} didn't run as often as it should.`)
  if (last.status === 'passed') return wrong(`${place} passes already, although nothing is built yet. Look for something that is only there when the criterion is true.`, last.wantsStatus === 'passed')
  return ['failed', 'timedOut'].includes(last.status) && last.wantsStatus === 'passed' ? null : wrong(`${place} ended as ${last.status}. It has to run to its end, and must not be marked as one that fails.`)
}

function problemsOfRuns(runs: Run[]): string[] {
  for (const { result, timedOut, output } of runs) {
    if (timedOut) return ["The tests didn't finish in time."]
    if (!result) return [`The tests ended without a result. They printed: ${short(output.slice(-400)) || 'nothing'}`]
  }
  return runs.flatMap(({ result }) => result!.errors).map(({ file, line, text }) => (file ? `${file}:${line ?? 1} ${text}` : text))
}

/**
 * Tests that failed before they came to an expectation about something that is there, such as at a button
 * that nobody has built yet. Only a trial run can tell whether they'd notice more than the button.
 */
export function undecided(tests: ReadTest[], runs: Run[]): ReadTest[] {
  return tests.filter(({ file, title, positives }) => {
    const last = runs.flatMap(({ result }) => result?.tests ?? []).findLast((each) => each.file === file && each.title === title)
    return !last?.failures.some(({ line, text }) => line !== null && positives.includes(line) && /\bexpect\b/.test(text))
  })
}

/** Why tests prove nothing: whatever they expect to be there was there before. What a trial run didn't come to is given the benefit of the doubt. */
export function judgeTrial(tests: ReadTest[], run: Run): string[] {
  const problems = problemsOfRuns([run])
  if (problems.length > 0) return problems
  return tests.flatMap(({ file, line, title, criterion, positives }) => {
    const tried = run.result!.tests.find((each) => each.file === file && each.title === title)?.tried ?? []
    const wasThere = (each: number) => tried.some((one) => one.line === each) && tried.every((one) => one.line !== each || one.passed)
    if (!positives.every(wasThere)) return []
    return [`${file}:${line} "${title}" would pass without the feature working: everything that it expects to be there (${positives.length === 1 ? 'line' : 'lines'} ${positives.join(', ')}) is there already, before anything is built. Add an expectation of something new that a visitor sees only once ${criterion} is true, such as await expect(page.getByText('…')).toBeVisible() with the words that appear.`]
  })
}
