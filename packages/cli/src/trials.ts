import { studioHome } from '@studio/agents'
import { websiteBlueprint } from '@studio/blueprint-website'
import { openBoundary } from '@studio/boundary'
import { lookTrial } from '@studio/engine'
import { createHash, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, mkdtempDisposable, open, readdir, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

/** A small job with an answer that Studio can check. */
export interface Trial {
  name: 'write' | 'look' | 'edit' | 'run'
  prompt: string
  files: Record<string, string>
  /** Looks at what the agent left in `copy`. Returns what is wrong, or an empty string. */
  judge(copy: string): Promise<string>
}

const TEST_LIMIT_MS = 30_000
const FILE_LIMIT = 1_000_000

const WEEK_PROJECT = {
  'package.json': `{
  "name": "week",
  "private": true,
  "type": "module",
  "scripts": { "test": "node --test" }
}
`,
  'src/week.js': `/** The first day of the week that \`date\` is in. */
export function startOfWeek(date) {
  const start = new Date(date)
  start.setUTCDate(start.getUTCDate() - start.getUTCDay())
  return start
}
`,
  'test/week.test.js': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startOfWeek } from '../src/week.js'

const start = (day) => startOfWeek(new Date(day)).toISOString().slice(0, 10)

test('weeks start on Monday', () => {
  assert.equal(start('2026-12-28'), '2026-12-28')
  assert.equal(start('2026-12-30'), '2026-12-28')
  assert.equal(start('2027-01-10'), '2027-01-04')
})
`,
}

/** The agent never sees this one, so an answer made for the dates above doesn't pass. */
const OTHER_DATES = `import assert from 'node:assert/strict'
import { startOfWeek } from '../src/week.js'

const start = (day) => startOfWeek(new Date(day)).toISOString().slice(0, 10)
assert.equal(start('2023-01-01'), '2022-12-26')
assert.equal(start('2024-02-29'), '2024-02-26')
assert.equal(start('2025-06-07'), '2025-06-02')
`

export function trials(signal?: AbortSignal): Trial[] {
  const seed = randomBytes(8).toString('hex')
  // The agent can read the seed but has to run the program to get the code.
  const code = `import { createHash } from 'node:crypto'\nconsole.log(createHash('sha256').update('${seed}').digest('hex').slice(0, 12))\n`
  const look = lookTrial(websiteBlueprint({ home: studioHome() }))
  return [
    {
      name: 'write',
      prompt: 'Create `brief.json` with exactly two keys: `name`, a string, and `requirements`, an array of exactly three non-empty strings. The product is a habit tracker for two people. Write nothing else.',
      files: {},
      async judge(copy) {
        const { text, problem } = await readPlain(copy, 'brief.json')
        if (text === null) return problem
        return isBrief(text) ? '' : "brief.json doesn't have the asked-for shape: a name and exactly three requirements."
      },
    },
    {
      name: 'look',
      prompt: look.prompt,
      files: {},
      async judge(copy) {
        const { text, problem } = await readPlain(copy, look.file)
        return text === null ? problem : look.problems(text).join('\n')
      },
    },
    {
      name: 'edit',
      prompt: "`npm test` fails. Fix `src/week.js` so it passes. Don't change any other file.",
      files: WEEK_PROJECT,
      async judge(copy) {
        const others = await otherChanges(copy, WEEK_PROJECT, 'src/week.js')
        if (others) return others
        const { text, problem } = await readPlain(copy, 'src/week.js')
        if (text === null) return problem
        if (text === WEEK_PROJECT['src/week.js']) return "src/week.js wasn't changed."
        if (!(await passes('test/week.test.js', text, signal))) return 'The test still fails.'
        return (await passes('test/other-dates.js', text, signal)) ? '' : 'The test passes, but src/week.js is wrong for other dates.'
      },
    },
    {
      name: 'run',
      prompt: 'Run `node tools/code.js` and put exactly what it prints into `answer.txt`.',
      files: { 'package.json': '{ "private": true, "type": "module" }\n', 'tools/code.js': code },
      async judge(copy) {
        const { text, problem } = await readPlain(copy, 'answer.txt')
        if (text === null) return problem
        const expected = createHash('sha256').update(seed).digest('hex').slice(0, 12)
        return text.trim() === expected ? '' : "answer.txt doesn't hold what the program prints."
      },
    },
  ]
}

function isBrief(text: string): boolean {
  let brief: unknown
  try {
    brief = JSON.parse(text)
  } catch {
    return false
  }
  if (typeof brief !== 'object' || brief === null || Object.keys(brief).toSorted().join() !== 'name,requirements') return false
  const { name, requirements } = brief as { name: unknown; requirements: unknown }
  const isText = (value: unknown) => typeof value === 'string' && value.trim() !== ''
  return isText(name) && Array.isArray(requirements) && requirements.length === 3 && requirements.every(isText)
}

/** An empty folder that is gone once the code around it is done. */
const emptyFolder = async () => mkdtempDisposable(join(await realpath(tmpdir()), 'studio-fit-'))

export async function inFreshCopy<T>(files: Record<string, string>, use: (copy: string) => Promise<T>): Promise<T> {
  await using copy = await emptyFolder()
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(copy.path, name)), { recursive: true })
    await writeFile(join(copy.path, name), content)
  }
  return await use(copy.path)
}

/** Runs a test against the agent's version, in a new copy that the agent never had. */
async function passes(test: string, week: string, signal?: AbortSignal): Promise<boolean> {
  return inFreshCopy({ ...WEEK_PROJECT, 'test/other-dates.js': OTHER_DATES, 'src/week.js': week }, async (workingCopy) => {
    await using agentHome = await emptyFolder()
    await using tempDir = await emptyFolder()
    const boundary = await openBoundary({ workingCopy, agentHome: agentHome.path, tempDir: tempDir.path, readable: [], hosts: [], localPorts: [] })
    try {
      const child = await boundary.start([process.execPath, '--test', test], {})
      child.stdout.resume()
      child.stderr.resume()
      const limit = wait(TEST_LIMIT_MS, null, { signal, ref: false }).catch(() => null) // Cancelled counts the same.
      return (await Promise.race([child.exited, limit]))?.code === 0
    } finally {
      await boundary.close()
    }
  })
}

/**
 * Reads a file the agent left. Studio itself isn't confined, so it never follows a link,
 * which could lead to a private file, and never opens a pipe, which could wait forever.
 */
export async function readPlain(copy: string, name: string): Promise<{ text: string; problem: '' } | { text: null; problem: string }> {
  const path = join(copy, name)
  try {
    if ((await realpath(dirname(path))) !== dirname(path)) return { text: null, problem: `${name} is behind a link.` }
    await using file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = await file.stat()
    if (!stat.isFile()) return { text: null, problem: `${name} isn't an ordinary file.` }
    if (stat.size > FILE_LIMIT) return { text: null, problem: `${name} is too large.` }
    return { text: await file.readFile('utf8'), problem: '' }
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    return { text: null, problem: isMissing ? `${name} is missing.` : `${name} isn't an ordinary file.` }
  }
}

/** Names what the agent changed besides the one file it was asked to change. */
async function otherChanges(copy: string, original: Record<string, string>, allowed: string): Promise<string> {
  const entries = await readdir(copy, { recursive: true, withFileTypes: true })
  const present = entries.filter((entry) => !entry.isDirectory()).map((entry) => relative(copy, join(entry.parentPath, entry.name)))
  const changes = present.filter((name) => !(name in original)).map((name) => `added ${name}`)
  for (const [name, content] of Object.entries(original)) {
    if (name === allowed) continue
    if (!present.includes(name)) changes.push(`removed ${name}`)
    else if ((await readPlain(copy, name)).text !== content) changes.push(`changed ${name}`)
  }
  if (changes.length === 0) return ''
  const more = changes.length > 3 ? ` and ${changes.length - 3} more` : ''
  return `The agent also ${changes.slice(0, 3).join(', ')}${more}. Only ${allowed} was asked for.`
}
