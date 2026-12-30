// The window's side of the engine.
import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, statSync, truncateSync } from 'node:fs'
import type { AppPlace, SavedKeys, ToEngine, ToWindow } from './channel.ts'

const LARGEST_LOG = 1_000_000

export interface EngineOptions {
  /** The Node that runs it, and everything it starts. */
  node: string
  program: string
  /** Where it runs. It mustn't be a project's folder. */
  folder: string
  env: NodeJS.ProcessEnv
  log: string
  keys?: SavedKeys
  onAddress(url: string): void
  /** `problem` is what the engine said about it, if anything. */
  onEnd(problem: string | null): void
  /** How long a stop may take. Jobs get a few seconds to end by themselves. */
  stopLimitMs?: number
}

export interface EngineProcess {
  pid: number | undefined
  apps(): Promise<AppPlace[]>
  /** Resolves once every job from now on gets these instead. */
  useKeys(keys: SavedKeys): Promise<void>
  /** Stops every job, then the engine. */
  stop(): Promise<void>
}

export function startEngine({ node, program, folder, env, log, keys = {}, onAddress, onEnd, stopLimitMs = 30_000 }: EngineOptions): EngineProcess {
  if (existsSync(log) && statSync(log).size > LARGEST_LOG) truncateSync(log)
  const file = openSync(log, 'a', 0o600)
  // It writes to the file itself, so it can still say something when the window is gone.
  const child = spawn(node, ['--disable-sigusr1', program], { cwd: folder, env: withoutLeads(env), stdio: ['ignore', file, file, 'ipc'] })
  closeSync(file)

  const asked = new Map<number, (apps: AppPlace[]) => void>()
  const givenKeys = new Map<number, () => void>()
  let asks = 0
  let problem: string | null = null
  const ended = Promise.withResolvers<void>()
  const end = () => {
    for (const answer of asked.values()) answer([])
    asked.clear()
    for (const answer of givenKeys.values()) answer()
    givenKeys.clear()
    ended.resolve()
    onEnd(problem)
  }
  child.on('message', (message: ToWindow) => {
    if (message.is === 'address') onAddress(message.url)
    else if (message.is === 'problem') problem = message.text
    else if (message.is === 'keys-used') {
      givenKeys.get(message.ask)?.()
      givenKeys.delete(message.ask)
    } else {
      asked.get(message.ask)?.(message.apps)
      asked.delete(message.ask)
    }
  })
  child.once('error', (error) => {
    if (child.pid === undefined) {
      problem = `Studio's own Node can't start: ${error.message}`
      end()
    }
  })
  child.once('close', end) // After the last message, unlike 'exit'.
  const tell = (message: ToEngine) => void (child.connected && child.send(message, () => {}))
  // Over the channel, because everyone on this computer can read the command and other programs of the user the variables.
  const useKeys = (keys: SavedKeys) => new Promise<void>((resolve) => {
    if (!child.connected) return resolve()
    givenKeys.set(++asks, resolve)
    tell({ do: 'use-keys', ask: asks, keys })
  })
  void useKeys(keys)

  return {
    useKeys,
    pid: child.pid,
    apps: () => new Promise((resolve) => {
      if (!child.connected) return resolve([])
      asked.set(++asks, resolve)
      tell({ do: 'list-apps', ask: asks })
    }),
    async stop() {
      tell({ do: 'stop' })
      const timer = setTimeout(() => child.kill('SIGKILL'), stopLimitMs)
      await ended.promise
      clearTimeout(timer)
    },
  }
}

/** Without what is meant for another Node or for Electron, and could make this one load something else. */
function withoutLeads(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !/^(NODE_OPTIONS|NODE_PATH|ELECTRON_.*)$/.test(name)))
}
