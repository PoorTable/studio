import { AGENTS, findCommand, INSTALL_COMMAND, MODEL_SERVERS, MODELS, modelsOn, programsFolder, studioHome, type ModelId } from '@studio/agents'
import { browserProblem, GET_BROWSER } from '@studio/blueprint-website'
import { ActionError, type ModelSetup, type Need, type Setup, type SetupAction, type SetupState, type TestKind, type TestRun, type Work } from '@studio/project'
import { execFile, fork, type ChildProcess } from 'node:child_process'
import { accessSync, constants, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, extname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { Keys } from './keys.ts'
import { isSignedIn } from './launch.ts'
import type { News, Order } from './setup-process.ts'

const run = promisify(execFile)
const PROGRAM = join(import.meta.dirname, `setup-process${extname(import.meta.filename)}`)
/** Longer than an agent takes to end. */
const STOP_LIMIT_MS = 20_000

const LOCAL_PAGES = [{ name: 'Ollama', address: 'https://ollama.com/download' }, { name: 'LM Studio', address: 'https://lmstudio.ai/download' }]

/** Something that was started. `news` is how it goes, and stays when it ends. */
interface Job { child: ChildProcess | null; ended: Promise<void>; isStopped: boolean; says: string | null; link: string | null; problem: string | null; test: TestRun | null }

/** What the Models page and the first start show and start. Nothing here runs without a click. */
export function openSetup(keys?: Keys): Setup {
  const jobs = new Map<string, Job>()
  const isRunning = (name: string) => Boolean(jobs.get(name)?.child)

  function start(name: string, order: Order, isTest = false): void {
    if (isRunning(name)) return
    mkdirSync(studioHome(), { recursive: true, mode: 0o700 })
    // It has the variables of a developer's terminal, but never a key that was saved. That comes with the order.
    const child = fork(PROGRAM, { cwd: studioHome(), execArgv: ['--disable-sigusr1'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
    const ended = Promise.withResolvers<void>()
    const job: Job = { child, ended: ended.promise, isStopped: false, says: null, link: null, problem: null, test: isTest ? { isRunning: true, steps: [], verdict: null, costUsd: null } : null }
    jobs.set(name, job)
    child.on('message', (news: News) => {
      if (news.is === 'says') job.says = news.text
      else if (news.is === 'link') job.link = news.address
      else if (news.is === 'step') job.test!.steps.push(news.step)
      else if (news.is === 'problem') job.problem = news.text
      else Object.assign(job.test!, { verdict: news.verdict, costUsd: news.costUsd })
    })
    const end = () => {
      if (!job.child) return
      job.child = null
      if (job.isStopped) jobs.delete(name)
      else if (job.test) {
        job.test.isRunning = false
        job.test.verdict ??= { isGood: false, text: job.problem ?? 'It ended before it was done. Try again.' }
      } else if (job.problem === null && child.exitCode !== 0) job.problem = 'It ended before it was done. Try again.'
      ended.resolve()
    }
    child.once('error', end)
    child.once('close', end)
    child.send(order, () => {})
  }

  async function stop(name: string): Promise<void> {
    const job = jobs.get(name)
    if (!job?.child) return
    job.isStopped = true
    const { child } = job
    child.send('stop', () => {})
    const timer = setTimeout(() => child.kill('SIGKILL'), STOP_LIMIT_MS)
    await job.ended
    clearTimeout(timer)
  }

  function workOf(name: string): Work | null {
    const job = jobs.get(name)
    if (!job) return null
    if (job.child) return { is: 'running', says: job.says, link: job.link }
    return job.problem === null ? null : { is: 'failed', problem: job.problem }
  }

  async function needs(): Promise<Need[]> {
    const git = await gitNeed()
    const apple = jobs.get('install git')
    const isWithApple = !git.isReady && apple && !apple.child && apple.problem === null
    return [
      ...Object.values(AGENTS).map(({ id, name, vendor, packages, commands, sizes }) => ({
        id, name, vendor, purpose: `Runs ${list(Object.values(MODELS).filter(({ agent }) => agent === id).map(({ label, company }) => (company ? label : 'local models')))}`,
        isReady: findCommand(id, commands[0]!) !== null, command: INSTALL_COMMAND.join(' '),
        details: `${packages.join(' and ')}, from npm, into ${programsFolder().replace(homedir(), '~')}`,
        size: size(sizes[`${process.platform}-${process.arch}`]), advice: null, work: workOf(`install ${id}`),
      })),
      {
        id: 'browser', name: 'A browser for the checks', vendor: 'Playwright, by Microsoft', purpose: 'Opens your website and tests it', isReady: browserProblem() === null,
        command: GET_BROWSER.command.join(' '), details: `Chromium without a window, into ${GET_BROWSER.folder.replace(homedir(), '~')}`, size: size(GET_BROWSER.size), advice: null, work: workOf('install browser'),
      },
      { ...git, work: isWithApple ? { is: 'elsewhere', says: 'Apple\'s own window installs it now. This page notices when it\'s done.' } : git.isReady ? null : workOf('install git') },
    ]
  }

  async function setupOf(id: ModelId): Promise<ModelSetup> {
    const { agent, company, suggestedEnv, keyPage, signIn } = MODELS[id]
    return {
      model: id, need: agent,
      key: suggestedEnv && keyPage ? { state: keys?.of(id)?.state ?? null, isInVariable: Boolean(process.env[suggestedEnv]), variable: suggestedEnv, page: keyPage } : null,
      plan: signIn && { isIn: isSignedIn(id), work: workOf(`sign-in ${id}`) },
      local: company === null ? await localModels() : null,
      tests: { fit: jobs.get(`fit ${id}`)?.test ?? null, escape: jobs.get(`escape ${id}`)?.test ?? null },
    }
  }

  return {
    async state(): Promise<SetupState> {
      const [all, models] = await Promise.all([needs(), Promise.all(Object.values(MODELS).map(({ id }) => setupOf(id)))])
      return { needs: all, models }
    },
    async act(action: SetupAction) {
      if (action.do === 'install') {
        const need = (await needs()).find(({ id }) => id === action.need)
        if (!need?.command) throw new ActionError('Studio can\'t install this.')
        if (!need.isReady) start(`install ${need.id}`, { do: 'install', need: need.id })
        return
      }
      if (action.do === 'stop') {
        const { what, of } = action
        await Promise.all((what === 'test' ? ['fit', 'escape'] : [what]).map((kind) => stop(`${kind} ${of}`)))
        return
      }
      const model = MODELS[knownModel(action.model)]
      if (!findCommand(model.agent, model.command[0]!)) throw new ActionError(`Install ${AGENTS[model.agent].name} first.`)
      if (action.do === 'sign-in') {
        if (!model.signIn) throw new ActionError(`${model.label} uses a key.`)
        return start(`sign-in ${model.id}`, { do: 'sign-in', model: model.id })
      }
      if (!model.company && !action.localModel) throw new ActionError('Say which local model to test, such as qwen3:8b.')
      // Both use the agent's own folder, and each says what the other did.
      const others: TestKind[] = ['fit', 'escape']
      if (others.some((kind) => isRunning(`${kind} ${model.id}`))) throw new ActionError('A test of this model is running already.')
      const own = keys?.of(model.id)?.key ?? null
      const { suggestedEnv } = model
      const passEnv = own === null && suggestedEnv && process.env[suggestedEnv] && !isSignedIn(model.id) ? [suggestedEnv] : []
      start(`${action.test} ${model.id}`, { do: 'test', model: model.id, test: action.test, localModel: model.company ? null : action.localModel, passEnv, key: own, inApp: keys !== undefined }, true)
    },
    close: async () => void await Promise.all([...jobs.keys()].map(stop)),
  }
}

function knownModel(id: string): ModelId {
  if (Object.hasOwn(MODELS, id)) return id as ModelId
  throw new ActionError('Studio doesn\'t know this model.')
}

async function localModels(): Promise<NonNullable<ModelSetup['local']>> {
  const found = await Promise.all((Object.keys(MODEL_SERVERS) as (keyof typeof MODEL_SERVERS)[]).map((kind) => modelsOn(kind)))
  return { isRunning: found.some((names) => names !== null), names: found.flatMap((names) => names ?? []), pages: LOCAL_PAGES }
}

const APPLE_GIT = '/usr/bin/git'

/** On a Mac without Apple's tools, `git` is there but only opens a window that offers them. So it isn't started to find out. */
async function gitNeed(): Promise<Omit<Need, 'work'>> {
  const program = (process.env.PATH ?? '').split(delimiter).filter((folder) => isAbsolute(folder)).map((folder) => join(folder, 'git')).find(isProgram)
  const isReady = program !== undefined && (process.platform !== 'darwin' || program !== APPLE_GIT || await run('xcode-select', ['-p']).then(() => true, () => false))
  const own = { id: 'git', name: 'Git', purpose: 'Keeps every version of your apps', isReady, details: null }
  if (process.platform === 'darwin') return { ...own, vendor: 'Apple', command: 'xcode-select --install', details: 'Apple\'s command line tools. Apple\'s own window opens and asks first', size: 'Apple\'s window says how large it is', advice: null }
  const [, command] = [['/usr/bin/apt', 'sudo apt install git'], ['/usr/bin/dnf', 'sudo dnf install git'], ['/usr/bin/pacman', 'sudo pacman -S git']].find(([tool]) => existsSync(tool!)) ?? []
  return { ...own, vendor: 'your system', command: null, size: null, advice: `Look for "git" in your system's software app and install it${command ? `, or run this in a terminal: ${command}` : ''}. This page notices when it's there.` }
}

function isProgram(file: string): boolean {
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

const round = (millions: number) => (millions >= 1000 ? `${(millions / 1000).toFixed(1)} GB` : `${Math.round(millions / 10) * 10} MB`)
const size = (sizes: number[] | undefined) => (sizes ? `About ${round(sizes[0]!)} to download, ${round(sizes[1]!)} on your disk` : null)

const list = (names: string[]) => names.join(' and ')
