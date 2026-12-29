#!/usr/bin/env node
import { createAgentHome, launchFor, MODELS, plainText, SetupError, studioHome, type Launch, type ModelId } from '@studio/agents'
import { checkBoundary } from '@studio/boundary'
import { spawn } from 'node:child_process'
import { chmod, lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { runFit, type FitJob, type FitReport } from './fit.ts'
import { untilInterrupted } from './interrupt.ts'

const EXIT = { fitForAll: 0, fitForFewer: 1, setupProblem: 2, interrupted: 130 }
const ALL_STEPS = 5
const LOOKUP_MODEL = 'any'

const USAGE = `Usage:
  studio doctor                    List the models and what each one needs
  studio doctor <model> [options]  Give a model three small jobs and say what it suits
  studio signin <model>            Sign in with a plan instead of a key

Models: ${Object.keys(MODELS).join(', ')}

Options:
  --pass-env NAME  Pass a variable on to the agent, such as a key. Can be repeated.
  --model NAME     The local model to use, such as qwen3:8b or lmstudio/qwen3-8b
  --yes            Don't ask before using a model that may cost money
  --json           Print the result as JSON`

const JOB_NAMES: Record<FitJob['name'], string> = { write: 'Write a file', edit: 'Fix a bug', run: 'Run a program' }

interface Options {
  passEnv: string[]
  model?: string
  yes: boolean
  json: boolean
}

async function main(args: string[]): Promise<number> {
  const { command, id, options } = parse(args)
  switch (command) {
    case undefined:
      console.log(USAGE)
      return 0
    case 'doctor':
      return id === undefined ? listModels() : doctor(modelId(id), options)
    case 'signin':
      if (id === undefined) throw new SetupError('Say which model to sign in to, for example: studio signin chatgpt')
      return signIn(modelId(id))
    default:
      throw new SetupError(`Studio doesn't know the command "${command}". Choose doctor or signin.`)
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
        yes: { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    })
    // Not repeated, because it may be a key.
    if (rest.length > 0) throw new Error('There is something after the model that Studio doesn\'t expect. Options start with --.')
    const options = { passEnv: values['pass-env'], model: values.model, yes: values.yes, json: values.json }
    return values.help ? { options } : { command, id, options }
  } catch (error) {
    throw new SetupError((error as Error).message)
  }
}

function modelId(name: string): ModelId {
  if (Object.hasOwn(MODELS, name)) return name as ModelId
  throw new SetupError(`Studio doesn't know "${name}". Choose claude, chatgpt, deepseek or local.`)
}

async function listModels(): Promise<number> {
  for (const { id, label, company } of Object.values(MODELS)) {
    let state = 'ready to try'
    try {
      launchFor(id, { passEnv: [], localModel: LOOKUP_MODEL })
    } catch (error) {
      if (!(error instanceof SetupError)) throw error
      state = error.message
    }
    console.log(`${label} (${id})\n  ${company ? `Sends your project's text to ${company}.` : 'Everything stays on this computer.'}\n  ${state}\n  Try it: ${tryCommand(id)}\n`)
  }
  return (await canConfine()) ? 0 : EXIT.setupProblem
}

function tryCommand(id: ModelId): string {
  const { signIn, suggestedEnv } = MODELS[id]
  if (id === 'local') return 'studio doctor local --model qwen3:8b'
  const withKey = `studio doctor ${id} --pass-env ${suggestedEnv}`
  return signIn ? `${withKey}, or sign in with: studio signin ${id}` : withKey
}

/** Studio never runs an agent it can't confine, so this comes before anything else. */
async function canConfine(): Promise<boolean> {
  const { ok, problems, warnings } = await checkBoundary()
  for (const line of [...problems, ...warnings]) console.error(line)
  return ok
}

async function doctor(id: ModelId, options: Options): Promise<number> {
  const { label, company, signIn, suggestedEnv } = MODELS[id]
  if (company && !signIn && options.passEnv.length === 0) {
    throw new SetupError(`${label} needs a key. Put it in a variable and name it: --pass-env ${suggestedEnv}`)
  }
  const launch = launchFor(id, { passEnv: options.passEnv, localModel: options.model })
  if (!(await canConfine())) return EXIT.setupProblem
  if (company && !options.yes && !(await agrees(company, options.json))) return EXIT.interrupted

  const report = await untilInterrupted((signal) => runFit(id, launch, signal, (job) => {
    if (!options.json) printJob(job)
  }))
  if (!report) return EXIT.interrupted
  await save(report)
  if (options.json) console.log(JSON.stringify(report, null, 2))
  else printReport(report, launch)
  return report.suits.length === ALL_STEPS ? EXIT.fitForAll : EXIT.fitForFewer
}

async function agrees(company: string, json: boolean): Promise<boolean> {
  // With --json, only the report goes to standard output.
  const terminal = createInterface({ input: process.stdin, output: json ? process.stderr : process.stdout })
  try {
    const noAnswer = new Promise<string>((resolve) => terminal.once('close', () => resolve('')))
    const question = terminal.question(`This sends three small jobs to ${company} and may cost money. Continue? [y/N] `)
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

function printReport({ suits, warnings, refusals, costUsd }: FitReport, { agentModel }: Launch): void {
  console.log(`\nSuits: ${suits.join(', ') || 'none of the steps'}`)
  if (agentModel) console.log(`Model: ${agentModel}`)
  console.log(`Cost: ${costUsd === null ? 'not reported' : `$${costUsd.toFixed(4)}`}`)
  for (const warning of warnings) console.log(warning)
  if (refusals.length > 0) console.log(`Blocked:\n${refusals.map(({ kind, target }) => indent(`${kind}: ${target}`)).join('\n')}`)
}

/** Agents influence this text. Indenting every line keeps it apart from what Studio says. */
function indent(text: string): string {
  return plainText(text).trimEnd().split('\n').map((line) => `    ${line}`).join('\n')
}

async function save(report: FitReport): Promise<void> {
  const folder = join(studioHome(), 'doctor')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await writeFile(join(folder, `${report.model}.json`), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
}

/**
 * Runs the vendor's own sign-in. It isn't confined, because it has to open the browser. So it gets
 * an empty home, not the agent's, where a job could have left settings that send the sign-in elsewhere.
 */
async function signIn(id: ModelId): Promise<number> {
  const { label, company, signIn: command, signInFile, suggestedEnv } = MODELS[id]
  if (!company) throw new SetupError("Local models don't need a sign-in.")
  if (!command || !signInFile) throw new SetupError(`${label} uses a key. Name the variable that holds it: studio doctor ${id} --pass-env ${suggestedEnv}`)
  const { agentHome } = launchFor(id, { passEnv: [] })
  await createAgentHome(agentHome)
  // These would lead it to the user's own settings and sign-in.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CODEX|OPENAI|XDG_(CONFIG|DATA|STATE|CACHE))_/.test(name)))
  const ignore = () => {} // The sign-in gets Ctrl+C too, and Studio waits for it.
  process.on('SIGINT', ignore)
  const home = await mkdtemp(join(studioHome(), 'signin-'))
  try {
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(command[0]!, command.slice(1), { stdio: 'inherit', env: { ...env, HOME: home } })
      child.once('error', () => reject(new SetupError(`${label} needs a program that isn't installed. Install it with: ${MODELS[id].install}`)))
      child.once('exit', (code) => resolve(code ?? EXIT.interrupted))
    })
    if (code !== 0) return code
    const saved = join(home, signInFile)
    if (!(await lstat(saved).catch(() => null))?.isFile()) {
      throw new SetupError(`${label}'s sign-in finished, but it saved nothing that Studio can use. Use a key instead: studio doctor ${id} --pass-env ${suggestedEnv}`)
    }
    // Start the settings folder afresh. A job could have left a link there.
    const folder = dirname(join(agentHome, signInFile))
    await rm(folder, { recursive: true, force: true })
    await mkdir(folder, { mode: 0o700 })
    await chmod(saved, 0o600)
    await rename(saved, join(agentHome, signInFile))
    return 0
  } finally {
    process.off('SIGINT', ignore)
    await rm(home, { recursive: true, force: true })
  }
}

// Without this, a reader that leaves, such as `| head`, would end Studio before it has cleaned up.
for (const output of [process.stdout, process.stderr]) output.on('error', () => {})

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  if (!(error instanceof SetupError)) throw error
  console.error(plainText(error.message))
  process.exitCode = EXIT.setupProblem
}
