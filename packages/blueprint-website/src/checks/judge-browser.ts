import type { ReadTest } from '../../inside/read-tests.ts'
import { WIDTH_OF, type BrowserResult, type BrowserTest } from '../../inside/results.ts'
import { siteErrors } from './build-output.ts'
import { short } from './failures.ts'
import { pageFor } from './pages.ts'

const PROJECTS = Object.keys(WIDTH_OF)
const PAGES = 'tests/pages.spec.ts'

/** Whether there's a real picture of a test, in the right width. */
export interface Shown { has(project: string, test: { file: string; title: string }): boolean }

interface Problem { place: string; width: string; text: string }

/**
 * Why the tests in the browser don't count. `tests` and `pages` are what Studio found in the files
 * before anything ran, and each one has to be there once for each width. `failed` holds titles.
 */
export function judgeBrowser({ tests, pages, ran: { result, passed, timedOut, output }, shown, log }: {
  tests: ReadTest[]
  pages: string[]
  ran: { result: BrowserResult | undefined; passed: boolean; timedOut: boolean; output: string }
  shown: Shown
  /** What the site printed. */
  log: string
}): { failures: string[]; failed: Set<string> } {
  const everything = new Set(tests.map(({ title }) => title))
  const nothing = (failure: string) => ({ failures: [failure, ...reported(log)], failed: everything })
  if (timedOut) return nothing("The tests in the browser didn't finish in time.")
  if (!result) return nothing(`The tests in the browser ended without a result. It printed: ${short(output.slice(-400)) || 'nothing'}`)

  const problems: Problem[] = []
  const failed = new Set<string>()
  const missing: Problem[] = []
  const known = [...tests, ...pages.map((page) => ({ file: PAGES, title: page, line: 1 }))]
  for (const test of known) {
    for (const project of PROJECTS) {
      const runs = result.tests.filter((each) => each.project === project && each.file === test.file && each.title === test.title)
      const found = runs.length === 0 ? undefined : runs.length > 1 ? [{ line: null, text: 'was reported more than once, which only happens when a test reports itself.' }] : problemsOf(runs[0]!, shown)
      const isPage = test.file === PAGES
      const name = isPage ? '' : `"${test.title}" `
      const place = (line: number | null) => (isPage ? `${test.title}:1` : `${test.file}:${line ?? test.line}`)
      if (found === undefined || found.length > 0) failed.add(test.title)
      if (found === undefined) missing.push({ place: place(null), width: project, text: `${name || 'This page '}didn't run.` })
      else problems.push(...found.map(({ line, text }) => ({ place: place(line), width: project, text: isPage ? text.split('\n')[0]!.replace(/^failed: /, '') : `${name}${text}` })))
    }
  }
  const extra = result.tests.filter((each) => each.project in WIDTH_OF && !known.some(({ file, title }) => file === each.file && title === each.title))
  problems.push(...extra.map(({ file, line, title, project }) => ({ place: `${file}:${line}`, width: project, text: `"${title}" wasn't in the file when Studio read it.` })))

  const errors = result.errors.map(({ file, line, text }) => (file ? `${file}:${line ?? 1} ${text}` : text))
  const failures = [...errors, ...byPlace(problems), ...rest(missing, problems.length + errors.length > 0)]
  if (failures.length === 0 && !passed) return nothing(`The tests in the browser ended with an error. It printed: ${short(output.slice(-400)) || 'nothing'}`)
  if (failures.length === 0 && result.status !== 'passed') return nothing(`The tests in the browser ended as ${result.status}.`)
  return { failures: failures.length > 0 ? [...failures, ...reported(log)] : [], failed }
}

function problemsOf({ status, wantsStatus, failures, checks, seen, project, file, title }: BrowserTest, shown: Shown): { line: number | null; text: string }[] {
  if (status !== 'passed') return failures.length > 0 ? failures.map(({ line, text }) => ({ line, text: `failed: ${text}` })) : [{ line: null, text: status === 'skipped' ? 'was skipped. Every test has to run.' : `ended as ${status}.` }]
  if (wantsStatus !== 'passed') return [{ line: null, text: 'is expected to fail, so it shows nothing.' }]
  if (checks === 0) return [{ line: null, text: 'checks nothing at this width. Say with await expect(…) what a visitor sees there.' }]
  if (!seen) return [{ line: null, text: "doesn't end on a page of the site. Use page, and end on what the criterion is about." }]
  return shown.has(project, { file, title }) ? [] : [{ line: null, text: 'left no picture of the page.' }]
}

/** The same problem at both widths is one line. */
const byPlace = (problems: Problem[]) => [...Map.groupBy(problems, ({ place, text }) => `${place}\n${text}`).values()].map((group) => `${group[0]!.place} [${[...new Set(group.map(({ width }) => width))].join(', ')}] ${group[0]!.text}`)

/** Once some have failed, the others may not have had their turn. */
function rest(missing: Problem[], hasFailures: boolean): string[] {
  const lines = byPlace(missing)
  return hasFailures && lines.length > 0 ? [`${lines.length} more ${lines.length === 1 ? 'test' : 'tests'} didn't run, because of the failures above.`] : lines
}

const reported = (log: string) => siteErrors(log).map((error) => `The site reported an error while the tests ran: ${error}`)

/** What makes the site hard to use for some people, on every page that a test has seen. */
export function judgeAccessibility(result: BrowserResult, files: string[]): string[] {
  return byPlace(result.tests.filter(({ project }) => project in WIDTH_OF).flatMap(({ project, file, title, seen }) => (seen?.accessibility ?? []).map((text) => ({
    place: `${file === PAGES ? title : pageFor(seen!.path, files) ?? seen!.path}:1`, width: project, text: `${file === PAGES ? '' : `after "${title}": `}${text}`,
  }))))
}
