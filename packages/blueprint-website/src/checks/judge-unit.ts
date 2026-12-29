import type { UnitResult } from '../../inside/results.ts'
import { short } from './failures.ts'

/** Why the unit tests don't count. `files` are the ones that Studio found before anything ran. */
export function judgeUnit(files: string[], result: UnitResult | undefined, { code, timedOut, output }: { code: number | null; timedOut: boolean; output: string }): string[] {
  if (timedOut) return ["The unit tests didn't finish. One of them waits for something that never comes, or repeats itself without end."]
  if (!result) return [`The unit tests ended without a result. Nothing in src/ may end the program, as process.exit does. It printed: ${short(output.slice(-400)) || 'nothing'}`]
  const failures = result.files.flatMap(({ file, state, failures: broken, tests }) => [
    ...broken.map(({ line, text }) => `${file}:${line ?? 1} Can't run: ${text}`),
    ...tests.flatMap((test) => {
      const place = `${file}:${test.line ?? 1} "${test.name}"`
      if (test.state === 'failed') return test.failures.length > 0 ? test.failures.map(({ line, text }) => `${file}:${line ?? test.line ?? 1} "${test.name}" failed: ${text}`) : [`${place} failed.`]
      if (test.state === 'skipped') return [`${place} was skipped. Every test has to run. Remove .skip, .todo and .only.`]
      if (test.state !== 'passed') return [`${place} didn't finish.`]
      return test.wantsFailure ? [`${place} is marked with .fails, so it shows nothing. Remove .fails, and expect what should happen.`] : []
    }),
    ...(tests.length === 0 && broken.length === 0 ? [`${file}:1 This file has no tests. Write one or remove the file.`] : []),
    ...(state !== 'passed' && broken.length === 0 && tests.length > 0 && tests.every((test) => test.state === 'passed') ? [`${file}:1 This file ended as ${state}.`] : []),
  ])
  failures.push(...files.filter((file) => !result.files.some((each) => each.file === file)).map((file) => `${file}:1 This file didn't run.`))
  failures.push(...result.errors.map((error) => `An error outside of the unit tests: ${error}`))
  if (failures.length === 0 && code !== 0) return [`The unit tests ended with an error. It printed: ${short(output.slice(-400)) || 'nothing'}`]
  return failures
}
