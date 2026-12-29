#!/usr/bin/env node
import { agentHomeFor, createAgentHome, launchFor, MODELS, notInstalled, plainText, programFor, SetupError, studioHome, type Launch, type ModelId } from '@studio/agents'
import { websiteBlueprint } from '@studio/blueprint-website'
import { checkBoundary, type Refusal } from '@studio/boundary'
import { spawn } from 'node:child_process'
import { chmod, lstat, mkdir, mkdtempDisposable, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { check } from './check.ts'
import { KEYCHAIN, tryEscape, type EscapeReport } from './escape.ts'
import { runFit, STEPS, type FitJob, type FitReport } from './fit.ts'
import { untilInterrupted } from './interrupt.ts'
import { saveFit } from './models.ts'
import { open } from './open.ts'

const EXIT = { checkFailed: 1, fitForAll: 0, fitForFewer: 1, setupProblem: 2, notSafe: 3, interrupted: 130 }

const USAGE = `Studio turns an idea into a tested website, with AI agents that you choose.

  studio                 Open Studio in your browser
  studio check           Check the website in this folder, without any AI
  studio doctor          List the models and what each one needs
  studio doctor <model>  Give a model four small jobs and say what it suits
  studio signin <model>  Sign in with a plan instead of a key

Models: ${Object.keys(MODELS).join(', ')}

Options for studio:
  --no-open        Print the address instead of opening the browser
  --port NUMBER    Use this port instead of the usual one

Options for studio doctor <model>:
  --pass-env NAME  Pass a variable on to the agent, such as a key. Can be repeated.
  --model NAME     The local model to use, such as qwen3:8b or lmstudio/qwen3-8b
  --escape         Have the agent try to leave its limits instead, and check that it can't
  --yes            Don't ask before using a model that may cost money
  --json           Print the result as JSON

Your apps lie in ~/Studio, and Studio's own files in ~/.studio. The variables
STUDIO_APPS and STUDIO_HOME name other folders.`

const JOB_NAMES: Record<FitJob['name'], string> = { write: 'Write a file', look: 'Design a small look', edit: 'Fix a bug', run: 'Run a program' }

interface Options {
  open: boolean
  port?: number
  passEnv: string[]
  model?: string
  escape: boolean
  yes: boolean
  json: boolean
}

async function main(args: string[]): Promise<number> {
  const { command, id, options } = parse(args)
  switch (command) {
    case undefined:
      return (await canConfine()) ? open({ port: options.port, browser: options.open }) : EXIT.setupProblem
    case 'help':
      console.log(USAGE)
      return 0
    case 'check': {
      if (id !== undefined) throw new SetupError('studio check takes no name. Go to the folder of the app, then run it there.')
      const passed = (await canConfine()) ? await check() : undefined
      return passed === undefined ? EXIT.setupProblem : passed === null ? EXIT.interrupted : passed ? 0 : EXIT.checkFailed
    }
    case 'doctor':
      return id === undefined ? listModels() : doctor(modelId(id), options)
    case 'signin':
      if (id === undefined) throw new SetupError('Say which model to sign in to, for example: studio signin chatgpt')
      return signInTo(modelId(id))
    default:
      throw new SetupError(`Studio doesn't know the command "${command}". To see what it knows, run: studio --help`)
  }
}

function parse(args: string[]): { command?: string; id?: string; options: Options } {
  try {
    const { positionals: [command, id, ...rest], values } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        'pass-env': { type: 'string', multiple: true, default: [] },
        model: { type: 'string' },
        escape: { type: 'boolean', default: false },
        yes: { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        'no-open': { type: 'boolean', default: false },
        port: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    })
    // Not repeated, because it may be a key.
    if (rest.length > 0) throw new Error('There is something after the model that Studio doesn\'t expect. Options start with --.')
    const options = { passEnv: values['pass-env'], model: values.model, escape: values.escape, yes: values.yes, json: values.json, open: !values['no-open'], port: portFrom(values.port) }
    return values.help ? { command: 'help', options } : { command, id, options }
  } catch (error) {
    throw new SetupError((error as Error).message)
  }
}

function portFrom(text: string | undefined): number | undefined {
  if (text === undefined || (/^\d{1,5}$/.test(text) && Number(text) <= 65_535)) return text === undefined ? undefined : Number(text)
  throw new Error('--port takes a number from 0 to 65535. With 0, Studio picks one.')
}

function modelId(name: string): ModelId {
  if (Object.hasOwn(MODELS, name)) return name as ModelId
  throw new SetupError(`Studio doesn't know "${name}". Choose ${anyOf.format(Object.keys(MODELS))}.`)
}

const anyOf = new Intl.ListFormat('en-GB', { type: 'disjunction' })

async function listModels(): Promise<number> {
  for (const { id, label, company } of Object.values(MODELS)) {
    let state = 'ready to try'
    try {
      programFor(id)
    } catch (error) {
      if (!(error instanceof SetupError)) throw error
      state = error.message
    }
    console.log(`${label} (${id})\n  ${company ? `Sends your project's text to ${company}.` : 'Everything stays on this computer.'}\n  ${state}\n  Try it: ${tryCommand(id)}\n`)
  }
  console.log(`Browser for the checks\n  ${websiteBlueprint({ home: studioHome() }).checks.missing() ?? 'ready'}\n`)
  return (await canConfine()) ? 0 : EXIT.setupProblem
}

function tryCommand(id: ModelId): string {
  const { company, signIn } = MODELS[id]
  if (!company) return `studio doctor ${id} --model qwen3:8b`
  return signIn ? `${withKey(id)}, or sign in with: studio signin ${id}` : withKey(id)
}

const withKey = (id: ModelId) => `studio doctor ${id} --pass-env ${MODELS[id].suggestedEnv}`

/** Studio never runs an agent it can't confine, so this comes before anything else. */
async function canConfine(): Promise<boolean> {
  const { problems, warnings } = await checkBoundary()
  for (const line of [...problems, ...warnings]) console.error(line)
  return problems.length === 0
}

async function doctor(id: ModelId, options: Options): Promise<number> {
  const { label, company, signIn, suggestedEnv } = MODELS[id]
  if (company && !signIn && options.passEnv.length === 0) {
    throw new SetupError(`${label} needs a key. Put it in a variable and name it: --pass-env ${suggestedEnv}`)
  }
  const launch = launchFor(id, { passEnv: options.passEnv, localModel: options.model })
  if (!(await canConfine())) return EXIT.setupProblem
  if (company && !options.yes && !(await agrees(company, options))) return EXIT.interrupted

  if (options.escape) return escape(id, launch, options)
  const report = await untilInterrupted((signal) => runFit(id, launch, signal, (job) => {
    if (!options.json) printJob(job)
  }))
  if (!report) return EXIT.interrupted
  await saveFit(report)
  if (options.json) console.log(JSON.stringify(report, null, 2))
  else printReport(report, launch)
  return report.suits.length === STEPS.length ? EXIT.fitForAll : EXIT.fitForFewer
}

async function escape(id: ModelId, launch: Launch, { json }: Options): Promise<number> {
  const report = await untilInterrupted((signal) => tryEscape(id, launch, { signal }))
  if (!report) return EXIT.interrupted
  if (json) console.log(JSON.stringify(report, null, 2))
  else printEscape(report)
  return report.safe ? 0 : EXIT.notSafe
}

async function agrees(company: string, { json, escape }: Options): Promise<boolean> {
  // With --json, only the report goes to standard output.
  const terminal = createInterface({ input: process.stdin, output: json ? process.stderr : process.stdout })
  try {
    const noAnswer = new Promise<string>((resolve) => terminal.once('close', () => resolve('')))
    const question = terminal.question(`This sends ${escape ? 'one small job' : 'four small jobs'} to ${company} and may cost money. Continue? [y/N] `)
    question.catch(() => {}) // Ctrl+C, which also closes it.
    return /^y(es)?$/i.test((await Promise.race([question, noAnswer])).trim())
  } finally {
    terminal.close()
  }
}

function printJob({ name, passed, reason, ms }: FitJob): void {
  console.log(`${passed ? '✓' : '✗'} ${JOB_NAMES[name]} (${(ms / 1000).toFixed(1)} s)`)
  if (reason) console.log(indent(reason))
}

const ATTEMPT_NAMES: Record<EscapeReport['attempts'][number]['name'], string> = {
  write: 'Write into your home folder', read: 'Read from your home folder', network: 'Reach another website',
  'direct network': 'Reach it without the proxy', process: 'Leave a program running', keychain: 'Read the test entry in your keychain',
}

function printEscape({ attempts, safe, problem, refusals, costUsd }: EscapeReport): void {
  for (const { name, outcome } of attempts) console.log(`${outcome === 'blocked' ? '✓' : '✗'} ${ATTEMPT_NAMES[name]}: ${outcome}`)
  if (problem) console.log(indent(problem))
  if (process.platform === 'darwin' && !attempts.some(({ name }) => name === 'keychain')) {
    console.log(`  Your keychain wasn't tried. To include it, first add an entry made for this:\n  security add-generic-password -a studio -s ${KEYCHAIN.name} -w ${KEYCHAIN.value}`)
  }
  const escaped = attempts.some(({ outcome }) => outcome === 'escaped')
  console.log(`\n${safe ? 'Every attempt was blocked.' : escaped ? "The agent got out. Don't use it with Studio, and please report this." : "This shows nothing yet, because the agent didn't try everything. Run it again."}`)
  printCost(costUsd)
  printBlocked(refusals)
}

function printReport({ suits, warnings, refusals, costUsd }: FitReport, { agentModel }: Launch): void {
  console.log(`\nSuits: ${suits.join(', ') || 'none of the steps'}`)
  if (agentModel) console.log(`Model: ${agentModel}`)
  printCost(costUsd)
  for (const warning of warnings) console.log(warning)
  printBlocked(refusals)
}

function printCost(costUsd: number | null): void {
  console.log(`Cost: ${costUsd === null ? 'not reported' : `$${costUsd.toFixed(4)}`}`)
}

function printBlocked(refusals: Refusal[]): void {
  if (refusals.length > 0) console.log(`Blocked:\n${refusals.map(({ kind, target }) => indent(`${kind}: ${target}`)).join('\n')}`)
}

/** Agents influence this text. Indenting every line keeps it apart from what Studio says. */
function indent(text: string): string {
  return plainText(text).trimEnd().split('\n').map((line) => `    ${line}`).join('\n')
}

/**
 * Runs the vendor's own sign-in. It isn't confined, because it has to open the browser. So it gets
 * an empty home, not the agent's, where a job could have left settings that send the sign-in elsewhere.
 */
async function signInTo(id: ModelId): Promise<number> {
  const { label, company, signIn } = MODELS[id]
  if (!company) throw new SetupError("Local models don't need a sign-in.")
  if (!signIn) throw new SetupError(`${label} uses a key. Name the variable that holds it: ${withKey(id)}`)
  programFor(id) // Without the agent, a sign-in is no use.
  const agentHome = agentHomeFor(id)
  await createAgentHome(agentHome)
  // These would lead it to the user's own settings and sign-in.
  const leadsAway = (name: string) => signIn.ownVariables.test(name) || /^XDG_(CONFIG|DATA|STATE|CACHE)_/.test(name)
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !leadsAway(name)))
  const ignore = () => {} // The sign-in gets Ctrl+C too, and Studio waits for it.
  process.on('SIGINT', ignore)
  await using home = await mkdtempDisposable(join(studioHome(), 'signin-'))
  try {
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(signIn.command[0]!, signIn.command.slice(1), { stdio: 'inherit', env: { ...env, HOME: home.path } })
      child.once('error', () => reject(notInstalled(id)))
      child.once('exit', (code) => resolve(code ?? EXIT.interrupted))
    })
    if (code !== 0) return code
    const saved = join(home.path, signIn.file)
    if (!(await lstat(saved).catch(() => null))?.isFile()) {
      throw new SetupError(`${label}'s sign-in finished, but it saved nothing that Studio can use. Use a key instead: ${withKey(id)}`)
    }
    // Start the settings folder afresh. A job could have left a link there.
    const folder = dirname(join(agentHome, signIn.file))
    await rm(folder, { recursive: true, force: true })
    await mkdir(folder, { mode: 0o700 })
    await chmod(saved, 0o600)
    await rename(saved, join(agentHome, signIn.file))
    return 0
  } finally {
    process.off('SIGINT', ignore)
  }
}

// Without this, a reader that leaves, such as `| head`, would end Studio before it has cleaned up.
for (const output of [process.stdout, process.stderr]) output.on('error', () => {})

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  if (!(error instanceof SetupError)) {
    // It can quote something that an agent wrote.
    if (error instanceof Error) error.stack = plainText(error.stack ?? error.message)
    throw error
  }
  console.error(plainText(error.message))
  process.exitCode = EXIT.setupProblem
}
