import type { FullResult, Reporter, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter'
import { relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { Asked, BrowserResult, Seen, Tried } from './results.ts'
import { save, takeKey } from './seal.ts'

/** Tells Studio what every single test did. Studio decides what that means. */
export default class implements Reporter {
  readonly #key = takeKey()
  readonly #tests: BrowserResult['tests'] = []
  readonly #errors: BrowserResult['errors'] = []

  onTestEnd(test: TestCase, { status, errors, steps, annotations }: TestResult) {
    const file = inProject(test.location.file)
    const told = <T>(what: string) => JSON.parse(annotations.findLast(({ type }) => type === `studio-${what}`)?.description ?? 'null') as T | null
    this.#tests.push({
      project: test.parent.project()?.name ?? '', file, title: test.titlePath().slice(3).join(' › '), line: test.location.line, status, wantsStatus: test.expectedStatus, checks: checksIn(steps, test.location.file),
      failures: errors.map((error) => ({ line: error.location && inProject(error.location.file) === file ? error.location.line : null, text: plain(error) })),
      seen: told<Seen>('seen'), asked: told<Asked>('asked'), broken: told<string[]>('broken') ?? [], tried: told<Tried[]>('tried') ?? [],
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
const checksIn = (steps: TestStep[], file: string): number[] => steps.filter(({ category }) => category === 'expect' || category === 'test.step')
  .flatMap(({ category, error, location, steps: inner }) => [...(category === 'expect' && !error && location?.file === file ? [location.line] : []), ...checksIn(inner, file)])

/** The error without colors and without the list of internal steps. */
const plain = ({ message = '', value = '' }: TestError) => stripVTControlCharacters(message || value).replace(/^Error: /, '').replace(/\n\s*Call log:[^]*$/, '')
