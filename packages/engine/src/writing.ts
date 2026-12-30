import { FormatError, parseAs, toQuotedYaml, type Hint } from '@studio/project'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { App } from './app.ts'
import type { Happening } from './events.ts'
import { countHints, hintPart } from './hints.ts'
import { hire, tried } from './hire.ts'
import { readPlain } from './leftovers.ts'
import type { JobStep } from './next.ts'
import { compose, inShort, packetLimit, type Part } from './packets.ts'
import { isSameModel, type Try } from './policy.ts'
import { unitOf } from './record.ts'

/** A job that ends in one or two files of a fixed form. Any agent can do it. */
export interface WritingJob {
  intro: string
  parts: Part[]
  files: { path: string; form: string }[]
  /** The project as the job sees it, or null for an empty folder. */
  commit: string | null
  packages?: boolean
  hints?: Hint[]
  /** Another step finds out whether the result is any good. */
  confirmedLater?: boolean
  /** Decides whether the files can be used, and what follows from them. */
  use(texts: string[]): Promise<Refusal | Happening[]>
}

export interface Refusal { problems: string[] }

/** `parseAs` reads no more than this either. */
const LARGEST_FILE = 1024 * 1024

export const RULES = `Work only in the current folder. Studio reads only the files named under “What to write” and checks them itself. Everything else that you change or say is ignored. Nobody can answer questions, so decide yourself.`

/** Gives a model a writing job and looks at what it wrote. */
export async function runWritingJob(app: App, step: JobStep, job: WritingJob): Promise<void> {
  const last = lastFailure(app, step)
  const limit = await limitFor(app, step)
  const hints = job.hints ?? []
  const prompt = compose(`${job.intro}\n\n${RULES}`, [
    problemPart(last),
    ...job.parts,
    ...job.files.map(({ path, form }) => ({ title: `What to write: \`${path}\``, text: form, must: true })),
    hintPart(hints),
  ], limit)
  if ('needs' in prompt) return app.append(tooSmall(step, prompt.needs, limit))

  const copy = job.commit ? await app.workshop.copy('job', job.commit, { packages: job.packages ? job.commit : undefined, signal: app.signal }) : await app.workshop.fresh('job')
  try {
    if (last?.draft && isSameModel(last.model, step.model)) await putDraft(copy, job, last.draft)
    const ended = await hire(app, step, copy, prompt.text)
    if (ended.outcome !== 'ok') return app.append(tried(step, ended, { hints }))

    const read = await Promise.all(job.files.map(({ path }) => readPlain(copy, path, LARGEST_FILE)))
    const missing = read.flatMap(({ problem }) => (problem ? [problem] : []))
    const texts = read.map(({ bytes }) => bytes?.toString('utf8') ?? '')
    const used = missing.length > 0 ? { problems: missing } : await orProblems(() => job.use(texts))
    const isUsable = Array.isArray(used)
    if (!isUsable || !job.confirmedLater) countHints(app, hints, isUsable)
    if (isUsable) return app.append(tried(step, ended, { hints }), ...used)
    app.append(tried(step, { ...ended, outcome: 'failed', problems: inShort(used.problems) }, { draft: JSON.stringify(texts), hints }))
  } finally {
    await app.workshop.remove(copy)
  }
}

export function lastFailure(app: App, { job, task }: JobStep): Try | undefined {
  return app.record.tries[unitOf(job, task)]?.findLast(({ outcome }) => outcome === 'failed')
}

export async function limitFor(app: App, { model }: JobStep): Promise<number> {
  return packetLimit(await app.options.contextOf(model).catch(() => null), app.options.isCloud(model))
}

/** Goes before everything else that may be cut, because it matters most. */
export function problemPart(last: Try | undefined): Part {
  return { title: 'Why the last try was refused', from: 'the checks', text: last?.problems.join('\n') ?? '' }
}

/** Another model may take in more, so this one is left out for now. */
export function tooSmall(step: JobStep, needs: number, limit: number): Happening {
  const problem = `This model can take in too little text for this job. The job needs about ${needs} characters, and a quarter of what the model reads is ${limit}.`
  return tried(step, { outcome: 'unavailable', problems: [problem], costUsd: null, ms: 0 })
}

/** The same model goes on from what it wrote, which is easier than starting over. */
async function putDraft(copy: string, { files }: WritingJob, draft: string): Promise<void> {
  const texts: string[] = JSON.parse(draft)
  for (const [index, { path }] of files.entries()) {
    if (!texts[index]) continue
    await mkdir(dirname(join(copy, path)), { recursive: true })
    await writeFile(join(copy, path), texts[index])
  }
}

async function orProblems<T>(work: () => Promise<T>): Promise<T | Refusal> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Unreadable) return { problems: error.problems }
    throw error
  }
}

/** The problems that `find` returns, or those of a file that can't be read at all. */
export function problemsOf(find: () => string[]): string[] {
  try {
    return find()
  } catch (error) {
    if (error instanceof Unreadable) return error.problems
    throw error
  }
}

class Unreadable extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(problems.join('\n'))
    this.problems = problems
  }
}

/** Reads one file and says which it was when something is wrong. */
export function parseFile<T extends Parameters<typeof parseAs>[0]>(schema: T, text: string, name: string) {
  try {
    return parseAs(schema, text)
  } catch (error) {
    if (error instanceof FormatError) throw new Unreadable(error.problems.map((problem) => `${name}: ${problem}`))
    throw error
  }
}

/** A short example in the form that Studio reads, with the one rule that models trip over. */
export function example(value: unknown): string {
  return `\`\`\`yaml\n${toQuotedYaml(value).trimEnd()}\n\`\`\`\n\nPut every text in double quotes, as in the example, and write \\" for a double quote inside a text.`
}
