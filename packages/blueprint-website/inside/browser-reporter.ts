import type { FullResult, Reporter, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter'
import { relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { BrowserResult, Seen } from './results.ts'
import { save, takeKey } from './seal.ts'

/** Tells Studio what every single test did. Studio decides what that means. */
export default class implements Reporter {
  readonly #key = takeKey()
  readonly #tests: BrowserResult['tests'] = []
  readonly #errors: BrowserResult['errors'] = []

  onTestEnd(test: TestCase, { status, errors, steps, annotations }: TestResult) {
    const file = inProject(test.location.file)
    const seen = annotations.find(({ type }) => type === 'studio-seen')?.description
    this.#tests.push({
      project: test.parent.project()?.name ?? '', file, title: test.titlePath().slice(3).join(' › '), line: test.location.line, status, wantsStatus: test.expectedStatus, checks: checksIn(steps),
      failures: errors.map((error) => ({ line: error.location && inProject(error.location.file) === file ? error.location.line : null, text: plain(error) })),
      seen: seen === undefined ? null : JSON.parse(seen) as Seen,
    })
  }

  onError(error: TestError) {
    this.#errors.push({ file: error.location ? inProject(error.location.file) : null, line: error.location?.line ?? null, text: plain(error) })
  }

  onEnd({ status }: FullResult) {
    save(this.#key, { status, tests: this.#tests, errors: this.#errors } satisfies BrowserResult)
  }

  printsToStdio() {
    return false
  }
}

const inProject = (file: string) => relative(process.cwd(), file)

/** Expectations in the test itself, and not those that Studio or a fixture adds around it. */
const checksIn = (steps: TestStep[]): number => steps.reduce((sum, { category, steps: inner }) => sum + (category === 'expect' ? 1 : category === 'test.step' ? checksIn(inner) : 0), 0)

/** The error without colors and without the list of internal steps. */
const plain = ({ message = '', value = '' }: TestError) => stripVTControlCharacters(message || value).replace(/^Error: /, '').replace(/\n\s*Call log:[^]*$/, '')
