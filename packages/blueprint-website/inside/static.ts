// Runs the checks that only read the project's files, next to each other.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { readTests } from './read-tests.ts'
import { save, takeKey } from './seal.ts'

export interface Lines { passed: boolean; lines: string[] }

const [before, ...own] = process.argv.slice(2)
const key = takeKey()

const run = (...command: string[]) => new Promise<Lines>((resolve) => {
  execFile(process.execPath, command, { maxBuffer: 100_000_000 }, (error, output, errors) => {
    const lines = output.split('\n').filter(Boolean)
    resolve({ passed: !error, lines: error && !lines.some((line) => /^\S.*:\d+ /.test(line)) ? [...lines, errors] : lines })
  })
})

async function types(): Promise<Lines> {
  const generated = await run(join(process.env.STUDIO_PACKAGES!, 'node_modules/next/dist/bin/next'), 'typegen')
  return generated.passed ? run('checks/code.ts', 'types') : generated
}

const [typed, linted, modules, design] = await Promise.all([types(), run('checks/code.ts', 'lint', 'circles'), run('checks/modules.ts'), run('checks/design.ts')])
save(key, { code: { passed: typed.passed && linted.passed, lines: [typed, linted].filter(({ passed }) => !passed).flatMap(({ lines }) => lines) }, modules, design, tests: readTests('tests/acceptance', before!, own) })
