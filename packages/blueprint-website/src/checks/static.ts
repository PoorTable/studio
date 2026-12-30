import type { CheckRequest } from '@studio/project'
import { cp, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ReadTest } from '../../inside/read-tests.ts'
import { git, treeOf } from './git.ts'
import { runIn, type Rooms } from './rooms.ts'

const TIME_LIMIT_MS = 3 * 60_000

interface Lines { passed: boolean; lines: string[] }
export interface Static {
  code: string[]
  modules: string[]
  design: string[]
  tests: ReadTest[]
  /** Why the acceptance tests can't count as they are. */
  testProblems: string[]
}

/** Runs the checks that only read files: types, lint, modules, design, and how the acceptance tests are written. */
export async function runStatic({ copy, base, task }: CheckRequest, rooms: Rooms, signal: AbortSignal): Promise<Static> {
  const room = await rooms.open('code')
  const before = join(room.policy.tempDir, 'before')
  for (const [path, { hash, mode }] of await treeOf(copy, base)) {
    if (!path.startsWith('tests/acceptance/') || !mode.startsWith('100')) continue
    const file = join(before, path.slice('tests/acceptance/'.length))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, await git(copy, ['cat-file', 'blob', hash]))
  }
  const { result, timedOut, output } = await runIn(room, ['node', '.studio/static.ts', before, ...task.criteria], { timeLimitMs: TIME_LIMIT_MS, signal })
  // A file can be written so that reading it never ends or breaks the reader.
  if (!result) return { code: [timedOut ? 'Reading the code took longer than 3 minutes. Write it more simply.' : `Reading the code stopped with an error. Write it more simply. ${output.slice(-300)}`], modules: [], design: [], tests: [], testProblems: ["The tests couldn't be read. Write them more simply."] }
  const { code, modules, design, tests } = result as { code: Lines; modules: Lines; design: Lines; tests: { tests: ReadTest[]; problems: { file: string; line: number; text: string }[] } }
  return {
    code: failuresIn(code), modules: failuresIn(modules), design: failuresIn(design), tests: tests.tests,
    testProblems: tests.problems.map(({ file, line, text }) => `${file}:${line} ${text}`),
  }
}

function failuresIn({ passed, lines }: Lines): string[] {
  if (passed) return []
  const found = lines.filter((line) => /^\S.*?:\d+ /.test(line))
  return found.length > 0 ? found : [`This check stopped with an error: ${lines.join(' ')}`]
}

/** Another room gets the acceptance tests of this one. */
export const copyTests = (from: string, to: string) => cp(join(from, 'tests/acceptance'), join(to, 'tests/acceptance'), { recursive: true, force: true })
