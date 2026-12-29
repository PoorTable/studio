import { MODELS, redact, runJob, SetupError, type JobResult, type Launch, type ModelId } from '@studio/agents'
import { openBoundary, type Refusal } from '@studio/boundary'
import { createHash, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, mkdtemp, open, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { loadedContext, runsElsewhere } from './local-model.ts'

export type Step = 'questions' | 'look' | 'planning' | 'tests' | 'building'

export interface FitJob {
  name: 'write' | 'edit' | 'run'
  passed: boolean
  /** Why it failed, for people. Empty when it passed. */
  reason: string
  ms: number
}

export interface FitReport {
  model: ModelId
  jobs: FitJob[]
  suits: Step[]
  warnings: string[]
  refusals: Refusal[]
  /** Null when the agent doesn't report it. */
  costUsd: number | null
}

interface Trial {
  name: FitJob['name']
  prompt: string
  files: Record<string, string>
  /** Looks at what the agent left in `copy`. Returns what is wrong, or an empty string. */
  judge(copy: string, launch: Launch, signal?: AbortSignal): Promise<string>
}

const JOB_LIMIT_MS = 5 * 60_000
const TEST_LIMIT_MS = 30_000
const FILE_LIMIT = 1_000_000
const BUILDING_CONTEXT = 64_000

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

function trials(): Trial[] {
  const seed = randomBytes(8).toString('hex')
  // The agent can read the seed but has to run the program to get the code.
  const code = `import { createHash } from 'node:crypto'\nconsole.log(createHash('sha256').update('${seed}').digest('hex').slice(0, 12))\n`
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
      name: 'edit',
      prompt: "`npm test` fails. Fix `src/week.js` so it passes. Don't change any other file.",
      files: WEEK_PROJECT,
      async judge(copy, launch, signal) {
        const others = await otherChanges(copy, WEEK_PROJECT, 'src/week.js')
        if (others) return others
        const { text, problem } = await readPlain(copy, 'src/week.js')
        if (text === null) return problem
        if (text === WEEK_PROJECT['src/week.js']) return "src/week.js wasn't changed."
        if (!(await passes('test/week.test.js', text, launch, signal))) return 'The test still fails.'
        return (await passes('test/other-dates.js', text, launch, signal)) ? '' : 'The test passes, but src/week.js is wrong for other dates.'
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

/** Gives a model three small jobs and says which of Studio's steps it suits. Studio looks at the files, not at what the agent says. */
export async function runFit(id: ModelId, launch: Launch, signal?: AbortSignal, onJob?: (job: FitJob) => void): Promise<FitReport> {
  const local = id === 'local' ? launch.agentModel : undefined
  const localServer = `http://127.0.0.1:${launch.localPorts[0]}`
  if (local) {
    const site = await runsElsewhere(local, localServer)
    if (site) throw new SetupError(`${local.replace('ollama/', '')} runs on ${site}, not on this computer. Choose a model that runs here.`)
  }
  const jobs: FitJob[] = []
  const refusals = new Map<string, Refusal>()
  let costUsd: number | null = null
  let cannotStart = false

  for (const trial of trials()) {
    let job: FitJob = { name: trial.name, passed: false, reason: "Not tried, because the job before it couldn't start.", ms: 0 }
    if (!cannotStart) {
      const { result, problem } = await inFreshCopy(trial.files, async (copy) => {
        const result = await runJob({ workingCopy: copy, prompt: trial.prompt, timeLimitMs: JOB_LIMIT_MS, allowPackages: false, signal }, launch)
        return { result, problem: result.outcome === 'finished' ? await trial.judge(copy, launch, signal) : explain(id, result) }
      })
      job = { name: trial.name, passed: problem === '', reason: redact(problem, launch.secrets), ms: result.ms }
      cannotStart = ['needs-sign-in', 'model-not-offered', 'cancelled'].includes(result.outcome)
      if (result.costUsd !== null) costUsd = (costUsd ?? 0) + result.costUsd
      for (const refusal of result.refusals) refusals.set(`${refusal.kind} ${refusal.target}`, refusal)
    }
    jobs.push(job)
    onJob?.(job)
  }

  const passed = (name: FitJob['name']) => jobs.some((job) => job.name === name && job.passed)
  const suits: Step[] = passed('write') ? ['questions', 'look', 'planning'] : []
  const warnings: string[] = []
  let canBuild = passed('write') && passed('edit') && passed('run')
  if (local) {
    const context = await loadedContext(local, localServer)
    if (context === null) {
      warnings.push(`Studio couldn't find out this model's context size. Building needs at least ${BUILDING_CONTEXT.toLocaleString('en-US')} tokens.`)
    } else if (context < BUILDING_CONTEXT) {
      canBuild = false
      const fix = local.startsWith('lmstudio/')
        ? 'Raise the context length in LM Studio and load the model again.'
        : `Restart Ollama with: OLLAMA_CONTEXT_LENGTH=${BUILDING_CONTEXT} ollama serve`
      warnings.push(`Context is ${context.toLocaleString('en-US')} tokens. Building needs at least ${BUILDING_CONTEXT.toLocaleString('en-US')}. ${fix}`)
    }
  }
  if (canBuild) suits.push('tests', 'building')
  return { model: id, jobs, suits, warnings, refusals: [...refusals.values()], costUsd }
}

function explain(id: ModelId, { outcome, detail }: JobResult): string {
  if (outcome !== 'needs-sign-in') return detail
  const { label, signIn, suggestedEnv } = MODELS[id]
  const ways = [signIn && `run: studio signin ${id}`, suggestedEnv && `pass a key that works with --pass-env ${suggestedEnv}`].filter(Boolean)
  return `${label} isn't signed in. To fix it, ${ways.join(', or ')}. ${detail}`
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

async function inFreshCopy<T>(files: Record<string, string>, use: (copy: string) => Promise<T>): Promise<T> {
  const copy = await realpath(await mkdtemp(join(tmpdir(), 'studio-fit-')))
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(copy, name)), { recursive: true })
      await writeFile(join(copy, name), content)
    }
    return await use(copy)
  } finally {
    await rm(copy, { recursive: true, force: true })
  }
}

/** Runs a test against the agent's version, in a new copy that the agent never had. */
async function passes(test: string, week: string, launch: Launch, signal?: AbortSignal): Promise<boolean> {
  return inFreshCopy({ ...WEEK_PROJECT, 'test/other-dates.js': OTHER_DATES, 'src/week.js': week }, (workingCopy) =>
    inFreshCopy({}, (agentHome) =>
      inFreshCopy({}, async (tempDir) => {
        const boundary = await openBoundary({ workingCopy, agentHome, tempDir, readable: launch.readable, hosts: [], localPorts: [] })
        try {
          const child = await boundary.start([process.execPath, '--test', test], {})
          child.stdout.resume()
          child.stderr.resume()
          const limit = AbortSignal.any([AbortSignal.timeout(TEST_LIMIT_MS), ...(signal ? [signal] : [])])
          const stopped = new Promise<{ code: null }>((resolve) => {
            if (limit.aborted) resolve({ code: null })
            limit.addEventListener('abort', () => resolve({ code: null }), { once: true })
          })
          return (await Promise.race([child.exited, stopped])).code === 0
        } finally {
          await boundary.close()
        }
      })))
}

/**
 * Reads a file the agent left. Studio itself isn't confined, so it never follows a link,
 * which could lead to a private file, and never opens a pipe, which could wait forever.
 */
async function readPlain(copy: string, name: string): Promise<{ text: string; problem: '' } | { text: null; problem: string }> {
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
