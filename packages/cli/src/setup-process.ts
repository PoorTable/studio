// One thing that the user started on the page, as a process of its own: an install, a sign-in or a test of a model.
// Only one confined agent can run in a process, and Studio's engine has its own. It ends when the engine does.
import { agentHomeFor, forgetKey, installAgent, MODELS, plainText, SetupError, studioHome, type AgentId, type ModelId } from '@studio/agents'
import { GET_BROWSER } from '@studio/blueprint-website'
import type { TestKind, TestRun } from '@studio/project'
import { spawn } from 'node:child_process'
import { ATTEMPT_NAMES, escapeVerdict, tryEscape } from './escape.ts'
import { JOB_NAMES, runFit, STEPS } from './fit.ts'
import { untilInterrupted } from './interrupt.ts'
import { withoutKeys } from './keys.ts'
import { launchOf } from './launch.ts'
import { saveFit } from './models.ts'
import { signIn } from './sign-in.ts'

export type Order =
  | { do: 'install'; need: string }
  | { do: 'sign-in'; model: ModelId }
  /** `key` comes this way because everyone on this computer can read a command. */
  | { do: 'test'; model: ModelId; test: TestKind; localModel: string | null; passEnv: string[]; key: string | null; inApp: boolean }

export type News =
  | { is: 'says'; text: string }
  | { is: 'link'; address: string }
  | { is: 'step'; step: TestRun['steps'][number] }
  | { is: 'verdict'; verdict: NonNullable<TestRun['verdict']>; costUsd: number | null }
  | { is: 'problem'; text: string }

// Above the work, which starts while this file is still being read.
const OUTCOMES = { blocked: 'Blocked', escaped: 'It got out', 'not tried': 'Not tried' }

const tell = (news: News) => void (process.connected && process.send!(news, () => {}))
const given = Promise.withResolvers<Order>()
const stopped = new AbortController()
process.on('disconnect', () => stopped.abort())
process.on('message', (message: Order | 'stop') => (message === 'stop' ? stopped.abort() : given.resolve(message)))

try {
  await untilInterrupted(async (interrupted) => {
    const signal = AbortSignal.any([interrupted, stopped.signal])
    const order = await Promise.race([given.promise, new Promise<null>((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true }))])
    if (!order || signal.aborted) return
    if (order.do === 'install') await install(order.need, signal)
    else if (order.do === 'sign-in') await signInTo(order.model, signal)
    else await testModel(order, signal)
  }, 'Stopping.')
} catch (error) {
  if (!stopped.signal.aborted) {
    const isForUser = error instanceof SetupError
    tell({ is: 'problem', text: isForUser ? plainText(error.message) : 'Studio ran into a problem that it doesn\'t know. Try again.' })
    // It can quote something that an agent wrote.
    if (!isForUser) console.error(plainText((error as Error)?.stack ?? String(error)))
  }
}
if (process.connected) process.disconnect()

async function install(need: string, signal: AbortSignal): Promise<void> {
  if (need === 'git') {
    // Only opens Apple's own window, which asks and installs.
    if (await run(['xcode-select', '--install'], process.env, signal) !== 0) throw new SetupError('Apple\'s window didn\'t open. Look for "Install Command Line Developer Tools" among your open windows, or look in System Settings under Software Update.')
    return
  }
  if (need !== 'browser') return installAgent(need as AgentId, { signal })
  // Other projects on this computer may use the browsers that lie next to it.
  const env = { ...withoutKeys(process.env), PLAYWRIGHT_BROWSERS_PATH: GET_BROWSER.folder, PLAYWRIGHT_SKIP_BROWSER_GC: '1' }
  const code = await run(GET_BROWSER.command, env, signal, (text) => {
    const percent = [...text.matchAll(/(\d{1,3})% of/g)].at(-1)?.[1]
    if (percent) tell({ is: 'says', text: `${percent}% downloaded` })
  })
  if (code !== 0 && !signal.aborted) throw new SetupError('The browser couldn\'t be downloaded. Check your internet connection and try again.')
}

async function signInTo(model: ModelId, signal: AbortSignal): Promise<void> {
  const { label, signIn: way } = MODELS[model]
  let said = ''
  let address: string | undefined
  const code = await signIn(model, (command, env) => run(command, env, signal, (text) => {
    said = (said + text).slice(-20_000)
    const found = plainText(said).split(/\s+/).find((word) => word.startsWith(way!.site) && URL.canParse(word))
    // Only once it's whole, which the space after it shows.
    if (found && !address && /\s$/.test(said)) tell({ is: 'link', address: address = found })
  }))
  if (code !== 0 && !signal.aborted) throw new SetupError(`The sign-in to ${label} didn't finish. Try again, or use a key instead.`)
}

async function testModel({ model, test, localModel, passEnv, key, inApp }: Extract<Order, { do: 'test' }>, signal: AbortSignal): Promise<void> {
  const launch = launchOf(model, { localModel, passEnv }, inApp ? { of: () => key === null ? null : { key, state: 'saved' } } : undefined)
  try {
    if (test === 'escape') {
      const { attempts, safe, problem, costUsd } = await tryEscape(model, launch, { signal })
      if (signal.aborted) return
      for (const { name, outcome } of attempts) tell({ is: 'step', step: { name: ATTEMPT_NAMES[name], passed: outcome === 'blocked', detail: OUTCOMES[outcome] } })
      return tell({ is: 'verdict', verdict: { isGood: safe, text: [escapeVerdict(attempts), plainText(problem)].filter(Boolean).join('\n') }, costUsd })
    }
    const report = await runFit(model, launch, signal, ({ name, passed, reason }) => tell({ is: 'step', step: { name: JOB_NAMES[name], passed, detail: plainText(reason).trim().slice(0, 1000) } }), inApp)
    if (signal.aborted) return
    await saveFit(report)
    const { suits, warnings, costUsd } = report
    const verdict = suits.length === STEPS.length ? 'It suits every step.' : suits.length === 0 ? 'It suits no step so far.' : 'It suits some steps. The table above says which.'
    tell({ is: 'verdict', verdict: { isGood: suits.length > 0, text: [verdict, ...warnings].join('\n') }, costUsd })
  } finally {
    const { signIn: way } = MODELS[model]
    if (way) forgetKey(agentHomeFor(model), way.file)
  }
}

/** Runs a vendor's own program outside the limits, and ends all of it on a stop. Resolves with its exit code. */
function run([program, ...args]: string[], env: NodeJS.ProcessEnv, signal: AbortSignal, onOutput?: (text: string) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(program!, args, { cwd: studioHome(), env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    const end = () => {
      try {
        process.kill(-child.pid!, 'SIGTERM')
      } catch {
        // It has ended.
      }
      setTimeout(() => child.kill('SIGKILL'), 3000).unref()
    }
    for (const output of [child.stdout, child.stderr]) output.setEncoding('utf8').on('data', (text: string) => onOutput?.(text))
    child.once('error', () => reject(new SetupError(`Studio can't start ${program}. Try again after you've started Studio again.`)))
    child.once('close', (code) => {
      signal.removeEventListener('abort', end)
      resolve(code ?? 1)
    })
    signal.addEventListener('abort', end, { once: true })
    if (signal.aborted) end()
  })
}
