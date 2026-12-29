import type { JobResult } from '@studio/agents'
import { CHECKS, toYaml, type AppState, type Blueprint, type CheckRequest, type CheckResult, type Hint, type Knowledge, type Lesson, type ModelChoice, type Settings } from '@studio/project'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { openStudio, type AgentJob, type Engine, type Options } from '../src/index.ts'
import { architecture, brief, look, requirement, screenshots, settings } from './samples.ts'

type Kind = 'questions' | 'brief' | 'look' | 'plan' | 'tests' | 'build' | 'lesson' | 'dispute'

export interface Call { kind: Kind; model: string; prompt: string; copy: string; job: AgentJob; task: string | null }
export interface Turn extends Call {
  write(path: string, text: string): void
  read(path: string): string | null
  /** What the agent does when nothing is scripted. */
  usual(): void
  parts: number
}
/** One job of the scripted agent. Without an answer, it says that it finished. */
export type Script = (turn: Turn) => Partial<JobResult> | void | Promise<Partial<JobResult> | void>

/** The first bytes of a PNG file, which is all that anything here looks at. */
const PICTURE = Buffer.from('\x89PNG\r\n\x1a\n and more', 'latin1')

const put = (folder: string, path: string, text: string | Buffer) => {
  mkdirSync(dirname(join(folder, path)), { recursive: true })
  writeFileSync(join(folder, path), text)
}
const get = (folder: string, path: string) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf8') : null)

/** Stands in for the website blueprint. A feature works when its public file says so. */
export function fakeBlueprint(changes: Partial<Blueprint> = {}, seen: { serving: string[]; installs: number; requests: CheckRequest[]; stopped: number } = { serving: [], installs: 0, requests: [], stopped: 0 }): Blueprint & { seen: typeof seen } {
  const feature = ({ copy, task }: CheckRequest) => get(copy, `src/features/${task.module}/index.ts`) ?? ''
  return {
    seen, id: 'fake', label: 'a small website', fonts: [{ name: 'Plain', use: 'everything' }], guides: [], rules: 'Write simple code.',
    components: async () => [{ name: 'Button', use: '<Button>Save</Button>' }],
    async create(folder, name) {
      put(folder, '.gitignore', 'node_modules/\n.next/\ndata/\n')
      put(folder, 'package.json', JSON.stringify({ name, dependencies: { next: '16.5.3' } }))
      put(folder, 'package-lock.json', '{"lockfileVersion":3}')
      put(folder, 'src/ui/index.ts', 'export const Button = 1\n')
    },
    async install(folder) {
      seen.installs++
      put(folder, 'node_modules/tool/bin.js', '1')
      mkdirSync(join(folder, 'node_modules/.bin'))
      symlinkSync('../tool/bin.js', join(folder, 'node_modules/.bin/tool'))
    },
    lookProblems: ({ colors }) => (colors.text === colors.background ? ['text on background has a contrast of 1.0 to 1.'] : []),
    async applyLook(folder, direction) {
      put(folder, 'studio/design/tokens.json', JSON.stringify({ color: { text: { $type: 'color', $value: direction.colors.text } }, name: direction.name }))
    },
    addLookPages: async (_, { directions }) => directions.map((_, index) => `/studio-look/${index + 1}`),
    async serve(folder) {
      const server = createServer((_, answer) => answer.end('hello'))
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const ended = Promise.withResolvers<string>()
      seen.serving.push(folder)
      return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ended: ended.promise,
        async stop() {
          if (!server.listening) return
          server.closeAllConnections()
          await new Promise((resolve) => server.close(resolve))
          seen.stopped++
          ended.resolve('')
        },
      }
    },
    checks: {
      names: CHECKS,
      missing: () => null,
      testFile: (id) => `tests/acceptance/${id}.spec.ts`,
      withoutTests: (text, ids) => (text.includes('TANGLED') && ids.length > 0 ? null : text.split('\n').filter((line) => !ids.some((id) => line.includes(`'${id}:`))).join('\n')),
      async confirmFailing(request) {
        seen.requests.push(request)
        const tests = [...new Set(request.task.criteria.map((id) => get(request.copy, `tests/acceptance/${id.split('.')[0]}.spec.ts`)))].join('\n')
        const passing = request.task.criteria.filter((id) => new RegExp(`'${id}: (?:USELESS|WORKS)`).test(tests))
        const problems = [...passing.map((id) => `The test of ${id} passes although nothing is built.`), ...(tests.includes('ODD') ? ["A test can't work."] : [])]
        return { ok: problems.length === 0, problems, ...(passing.length === problems.length && passing.length > 0 && { passing }) }
      },
      async run(request, onResult) {
        seen.requests.push(request)
        const checks: CheckResult[] = []
        const check = (name: CheckResult['check'], failures: string[]) => {
          const stopped = checks.some(({ outcome }) => outcome === 'failed')
          checks.push({ check: name, outcome: stopped ? 'not-run' : failures.length > 0 ? 'failed' : 'passed', failures: stopped ? [] : failures, ms: 1 })
          onResult?.(checks.at(-1)!)
        }
        const changed = execFileSync('git', ['diff', '--name-only', request.base], { cwd: request.copy, encoding: 'utf8' }).split('\n').filter(Boolean)
        const allowed = [`src/features/${request.task.module}/`, ...request.task.files, ...request.task.criteria.map((id) => `tests/acceptance/${id.split('.')[0]}.spec.ts`), ...(request.task.packages.length ? ['package'] : [])]
        check('scope', changed.filter((path) => !allowed.some((each) => path.startsWith(each))).map((path) => `${path} belongs to nobody`))
        check('code', feature(request).split('\n').flatMap((line, index) => (line.includes('BROKEN') ? [`src/features/${request.task.module}/index.ts:${index + 1} ${line}`] : [])))
        for (const name of ['modules', 'design', 'unit'] as const) check(name, [])
        const works = (id: string) => [feature(request), get(request.copy, `src/features/part-${/\d+/.exec(id)![0]}/index.ts`)].some((text) => text?.includes(`works ${id};`))
        const hasTest = (id: string) => get(request.copy, `tests/acceptance/${id.split('.')[0]}.spec.ts`)?.includes(`${id}: `)
        check('acceptance', [...request.tested.filter((id) => !hasTest(id)).map((id) => `There is no test for ${id}.`), ...request.task.criteria.filter((id) => !works(id)).map((id) => `${id}: nothing there`)])
        for (const name of ['accessibility', 'appearance'] as const) check(name, [])
        const criteria = request.task.criteria.map((id) => {
          for (const { file } of screenshots(id)) put(request.evidence, file, PICTURE)
          put(request.evidence, `${id}.webm`, 'film')
          return { id, outcome: works(id) ? 'passed' as const : 'failed' as const, tests: [`${id}: it works`], screenshots: screenshots(id), recording: `${id}.webm` }
        })
        return { checks, criteria }
      },
    },
    ...changes,
  }
}

export function fakeKnowledge(changes: Partial<Knowledge> = {}) {
  const lessons: Lesson[] = []
  const used: [string[], boolean][] = []
  const searches: Parameters<Knowledge['find']>[0][] = []
  const hint: Hint = { id: 'g1', kind: 'guide', title: 'How forms work', text: 'Forms need labels.', mayLeave: true }
  const knowledge: Knowledge = {
    find: (search) => (searches.push(search), [hint]),
    closest: () => lessons, used: (ids, passed) => void used.push([ids, passed]),
    save(draft, facts) {
      const lesson = { ...draft, ...facts, id: `l${lessons.length + 1}`, at: '', given: 0, passed: 0 }
      lessons.push(lesson)
      return { saved: lesson }
    },
    list: () => lessons, edit: () => ({ refused: 'Too long.' }), remove: () => {}, problem: () => null,
    ...changes,
  }
  return Object.assign(knowledge, { lessons, usedHints: used, searches })
}

const usual: Record<Kind, (turn: Turn, ids: string[]) => void> = {
  questions: ({ write, prompt }) => write('question.yaml', prompt.includes('You have asked 0') && !prompt.includes('The change to make')
    ? 'done: false\ntopic: audience\nquestion: Who will use it?\nchoices: [Me, Both of us]\nsuggestion: Both of us\n' : 'done: true\n'),
  brief: ({ write, prompt, parts }) => {
    const isChange = prompt.includes('The change to make')
    const numbers = Array.from({ length: isChange ? parts + 1 : parts }, (_, index) => index + 1)
    write('brief.yaml', toYaml(brief(numbers.map((number) => requirement(number)), isChange ? { name: 'Twosome' } : {})))
  },
  look: ({ write }) => write('look.yaml', toYaml(look())),
  plan: ({ write, prompt }) => {
    const ids = /in exactly one task: (.*?)\. The/.exec(prompt)![1]!.split(', ')
    const first = Number(/Number the tasks from T(\d+)/.exec(prompt)![1])
    const numbers = [...new Set(ids.map((id) => Number(/\d+/.exec(id)![0])))]
    write('plan.yaml', toYaml({ tasks: numbers.map((number, index) => ({ id: `T${first + index}`, title: `Build part ${number}`, module: `part-${number}`, criteria: ids.filter((id) => id.startsWith(`R${number}.`)), details: `Make part ${number}.` })) }))
    write('architecture.yaml', toYaml(architecture([1, 2, 3].filter((number) => number <= Math.max(...numbers)).map((number) => `part-${number}`))))
  },
  tests: ({ write, prompt }) => {
    for (const [, path] of prompt.matchAll(/What to write: `(.+?)`/g)) {
      const ids = [...new Set(prompt.match(/\bR\d+\.\d+/g))].filter((id) => path!.includes(`${id.split('.')[0]}.spec`))
      write(path!, ids.map((id) => `test('${id}: it works', async () => {})\n`).join(''))
    }
  },
  build: ({ write, prompt }, ids) => write(`src/features/${/src\/features\/([\w-]+)\//.exec(prompt)![1]}/index.ts`, ids.map((id) => `// works ${id};\n`).join('')),
  lesson: ({ write }) => write('lesson.yaml', 'title: Say it plainly\ntext: Plain words pass the check.\n'),
  dispute: ({ write }) => write('verdict.yaml', 'verdict: test-is-right\nreason: The brief says so.\n'),
}

const FILES: Record<string, Kind> = { 'question.yaml': 'questions', 'brief.yaml': 'brief', 'look.yaml': 'look', 'plan.yaml': 'plan', 'lesson.yaml': 'lesson', 'verdict.yaml': 'dispute' }

/** An agent that does what it's told in `scripts`, job by job for each kind, and good work after that. */
export function scriptedAgent(scripts: Partial<Record<Kind, (Script | null)[]>> = {}, parts = 1) {
  const calls: Call[] = []
  const left = Object.fromEntries(Object.entries(scripts).map(([kind, list]) => [kind, [...list]]))
  const agent: Options['agent'] = async ({ model, localModel }, job) => {
    const { prompt, workingCopy: copy } = job
    const file = /What to write: `(.+?)`/.exec(prompt)?.[1]
    const kind = file ? FILES[file] ?? 'tests' : 'build'
    const task = kind === 'build' ? /Make part (\d+)/.exec(prompt)?.[1] ?? null : null
    const call: Call = { kind, model: localModel ?? model, prompt, copy, job, task: task && `T${task}` }
    calls.push(call)
    const turn: Turn = {
      ...call, parts, write: (path, text) => put(copy, path, text), read: (path) => get(copy, path),
      usual: () => usual[kind](turn, [...new Set(prompt.split('## The part to build')[0]!.split('## What has to work')[1]?.match(/\bR\d+\.\d+/g))]),
    }
    const script = left[kind]?.shift()
    const answer = script ? await script(turn) : turn.usual()
    return { outcome: 'finished', text: 'All done, every test passes!', detail: '', refusals: [], costUsd: 0.1, ms: 1, ...answer }
  }
  return { agent, calls, count: (kind: Kind) => calls.filter((call) => call.kind === kind).length }
}

export interface World { studios: Engine[]; root: string; options: Options; blueprint: ReturnType<typeof fakeBlueprint>; knowledge: ReturnType<typeof fakeKnowledge>; agent: ReturnType<typeof scriptedAgent> }

/** `parts` is how many requirements the brief gets, and so how many tasks there are. */
export function world(t: TestContext, { scripts, parts = 1, blueprint = fakeBlueprint(), knowledge = fakeKnowledge(), ...changes }: Partial<Options> & { parts?: number; scripts?: Parameters<typeof scriptedAgent>[0]; blueprint?: ReturnType<typeof fakeBlueprint>; knowledge?: ReturnType<typeof fakeKnowledge> } = {}): World {
  const studios: Engine[] = []
  t.after(() => Promise.all(studios.map((studio) => studio.close()))) // Before the folder is removed.
  const root = tempFolder(t)
  const agent = scriptedAgent(scripts, parts)
  const options: Options = {
    home: join(root, 'home'), projects: join(root, 'projects'), blueprint, knowledge, agent: agent.agent,
    models: async () => [
      { id: 'red', label: 'Red', company: 'Red Inc.', problem: null, suggestedEnv: null, suits: null },
      { id: 'blue', label: 'Blue', company: 'Blue Inc.', problem: null, suggestedEnv: null, suits: null },
      { id: 'local', label: 'Local model', company: null, problem: null, suggestedEnv: null, suits: null },
    ],
    isCloud: ({ model }) => model !== 'local', contextOf: async () => 200_000,
    ...changes,
  }
  return { studios, root, options, blueprint, knowledge, agent }
}

/** Opens Studio until the test ends. */
export async function opened({ options, studios }: World): Promise<Engine> {
  const studio = await openStudio(options)
  studios.push(studio)
  return studio
}

/** Waits for a state. Fails with the last one when it doesn't come. */
export function until(studio: Engine, id: string, reached: (state: AppState) => unknown, withinMs = 20_000): Promise<AppState> {
  return new Promise((resolve, reject) => {
    const finish = (settle: () => void) => {
      clearTimeout(timer)
      stop()
      settle()
    }
    const look = () => {
      const state = studio.app(id)
      if (state && reached(state)) finish(() => resolve(state))
    }
    const stop = studio.onChange((changed) => { if (changed === id) queueMicrotask(look) })
    const timer = setTimeout(() => {
      const { step, waiting, doing, tasks, conversation } = studio.app(id)!
      finish(() => reject(new Error(`This state never came. The last one: ${JSON.stringify({ step, waiting, doing, tasks: tasks.map(({ id, status, attempt }) => [id, status, attempt]), said: conversation.slice(-4).map(({ text }) => text) }, null, 1)}`)))
    }, withinMs)
    look()
  })
}

/** Stands in for a user who agrees to everything, until the state is reached. */
export async function agreeUntil(studio: Engine, id: string, reached: (state: AppState) => unknown): Promise<AppState> {
  for (;;) {
    const state = await until(studio, id, (each) => reached(each) || ['answer', 'brief', 'look'].includes(each.waiting?.for ?? ''))
    if (reached(state)) return state
    if (state.waiting!.for === 'answer') await studio.act(id, { do: 'answer', answer: null })
    if (state.waiting!.for === 'brief') await studio.act(id, { do: 'approve-brief', brief: state.brief! })
    if (state.waiting!.for === 'look') await studio.act(id, { do: 'approve-look', direction: 0 })
  }
}

export const isDone = ({ step }: AppState) => step === 'done'
export const isWaitingFor = (what: string) => ({ waiting }: AppState) => waiting?.for === what

export const choice = (model: string, localModel: string | null = null): ModelChoice => ({ model, localModel, passEnv: [] })
export function withModels(models: ModelChoice[], changes: Partial<Settings> = {}): Settings {
  return settings({ models: { questions: models, design: models, planning: models, tests: models, building: models }, ...changes })
}

export const filesIn = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder, { recursive: true, encoding: 'utf8' }) : [])
export const gitIn = (folder: string, ...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim()
