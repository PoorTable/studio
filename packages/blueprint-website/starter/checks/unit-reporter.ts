import { relative } from 'node:path'
import type { Reporter, SerializedError, TestModule } from 'vitest/node'
import { report, type Problem } from './files.ts'

/** Prints one line for each unit test that fails. */
export default class implements Reporter {
  onTestRunEnd(modules: readonly TestModule[], errors: readonly SerializedError[]) {
    const problems = modules.flatMap((module): Problem[] => {
      const file = relative(process.cwd(), module.moduleId)
      const broken = module.errors().map((error) => ({ file, line: lineIn(error, file), text: `Can't run: ${error.message}` }))
      const failed = [...module.children.allTests('failed')].flatMap((test) => (test.result().errors ?? []).map((error) => ({
        file, line: lineIn(error, file) || (test.location?.line ?? 1), text: `"${test.fullName}" failed: ${error.message}`,
      })))
      return [...broken, ...failed]
    })
    report('unit', [...problems, ...errors.map((error) => ({ file: 'vitest.config.ts', line: 1, text: error.message }))])
  }
}

/** The line of the test file that an error came from. */
const lineIn = (error: Pick<SerializedError, 'stacks'>, file: string) =>
  error.stacks?.find((each) => relative(process.cwd(), each.file) === file)?.line ?? 1
