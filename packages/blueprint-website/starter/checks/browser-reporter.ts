import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult } from '@playwright/test/reporter'
import { relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { report, type Problem } from './files.ts'

/** Prints one line for each test that fails in the browser. */
export default class implements Reporter {
  readonly #problems: Problem[] = []
  #output = ''

  onBegin(_config: FullConfig, suite: Suite) {
    if (suite.allTests().length === 0) console.log('There are no tests yet.')
  }

  onTestEnd({ location, title, parent }: TestCase, { status, errors, annotations }: TestResult) {
    const width = parent.project()?.name ?? ''
    for (const { description } of annotations.filter(({ type }) => type === 'note')) console.log(`Note (${width}): ${description}`)
    if (status === 'passed') return
    const found = errors.length > 0 ? errors : [{ message: status === 'skipped' ? 'It was skipped.' : `It ended as ${status}.` }]
    for (const error of found) {
      // Problems that a test has already put into words bring their own place.
      const [, file, line, text] = /^(src\/[^\n:]+):(\d+) ([^]*)$/.exec(plain(error)) ?? []
      this.#problems.push(file ? { file, line: Number(line), text: `[${width}] ${text}` }
        : { file: relative(process.cwd(), location.file), line: error.location?.line ?? location.line, text: `[${width}] "${title}" failed: ${plain(error)}` })
    }
  }

  onError(error: TestError) {
    const { file = 'playwright.config.ts', line = 1 } = error.location ?? {}
    // When the site can't be built, the reason is in what the build printed.
    this.#problems.push({ file: relative(process.cwd(), file) || file, line, text: `${plain(error)} ${this.#output}` })
  }

  onStdErr(chunk: string | Buffer, test?: TestCase) {
    if (!test) this.#output = stripVTControlCharacters(this.#output + chunk).slice(-2000)
  }

  onEnd({ status }: FullResult) {
    if (status !== 'passed' && this.#problems.length === 0) this.#problems.push({ file: 'playwright.config.ts', line: 1, text: `The run ended as ${status}.` })
    report('browser', this.#problems)
  }

  printsToStdio() {
    return true
  }
}

/** The error without colors and without the list of internal steps. */
function plain({ message = '' }: { message?: string }): string {
  return stripVTControlCharacters(message).replace(/^Error: /, '').replace(/\n\s*Call log:[^]*$/, '')
}
