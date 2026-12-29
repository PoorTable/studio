import { relative } from 'node:path'
import type { Reporter, SerializedError, TestModule } from 'vitest/node'
import type { Failure, UnitResult } from './results.ts'
import { save, takeKey } from './seal.ts'

/** Tells Studio what every single test did. Studio decides what that means. */
export default class implements Reporter {
  readonly #key = takeKey()

  onTestRunEnd(modules: readonly TestModule[], errors: readonly SerializedError[]) {
    const files = modules.map((module) => {
      const file = relative(process.cwd(), module.moduleId)
      const failure = (error: Pick<SerializedError, 'stacks' | 'message'>): Failure => ({
        line: error.stacks?.find((each) => relative(process.cwd(), each.file) === file)?.line ?? null, text: error.message,
      })
      return {
        file, state: module.state(), failures: module.errors().map(failure),
        tests: [...module.children.allTests()].map((test) => ({
          name: test.fullName, line: test.location?.line ?? null, state: test.result().state, wantsFailure: test.options.fails === true, failures: (test.result().errors ?? []).map(failure),
        })),
      }
    })
    save(this.#key, { files, errors: errors.map(({ message }) => message) } satisfies UnitResult)
  }
}
