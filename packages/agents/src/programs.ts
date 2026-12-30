// The programs that run the models: what they are, and how they get into Studio's own folder.
import { runConfined } from '@studio/boundary'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { cp, mkdir, mkdtempDisposable, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { studioHome } from './home.ts'
import { SetupError } from './setup-error.ts'
import { plainText } from './text.ts'

export type AgentId = 'claude' | 'codex' | 'opencode'

export interface AgentProgram {
  id: AgentId
  /** As people know it. */
  name: string
  vendor: string
  /** With the exact versions. `programs/<id>/package-lock.json` pins all that they need, with checksums. */
  packages: string[]
  /** What Studio starts from it. */
  commands: string[]
  /** One of its commands that only says its version. Shows that the part for this computer is there. */
  proof?: string[]
  /** In millions of bytes, by system: to download, and on the disk. Asked from the registry on 29 December 2026. */
  sizes: Record<string, [download: number, disk: number]>
}

export const AGENTS: Record<AgentId, AgentProgram> = {
  claude: {
    id: 'claude', name: 'Claude Code', vendor: 'Anthropic', packages: ['@agentclientprotocol/claude-agent-acp@0.120.1'], commands: ['claude-agent-acp'],
    sizes: { 'darwin-arm64': [172, 397], 'darwin-x64': [171, 376], 'linux-arm64': [181, 408], 'linux-x64': [177, 384] },
  },
  codex: {
    id: 'codex', name: 'Codex', vendor: 'OpenAI', packages: ['@agentclientprotocol/codex-acp@2.18.0', '@openai/codex@0.180.0'], commands: ['codex-acp', 'codex'], proof: ['codex', '--version'],
    sizes: { 'darwin-arm64': [151, 404], 'darwin-x64': [162, 428], 'linux-arm64': [169, 452], 'linux-x64': [166, 452] },
  },
  opencode: {
    id: 'opencode', name: 'OpenCode', vendor: 'OpenCode', packages: ['@opencode/cli@2.6.7'], commands: ['opencode'], proof: ['opencode', '--version'],
    sizes: { 'darwin-arm64': [114, 235], 'darwin-x64': [228, 476], 'linux-arm64': [253, 525], 'linux-x64': [516, 1083] },
  },
}

const REGISTRY = 'registry.npmjs.org:443'
const TIME_LIMIT_MS = 30 * 60_000
/** npm waits over two minutes for a connection that isn't there. Nobody watches a button that long. */
const SHORT_WAITS = { npm_config_fetch_retry_mintimeout: '1000', npm_config_fetch_retry_maxtimeout: '5000' }
const LISTS = join(import.meta.dirname, '../programs')

/**
 * What "Install" runs, exactly as the user sees it before. `ci` takes only what the list beside it pins, by
 * checksum. `npm install <package>` would ask the registry anew and believe whatever it answers.
 */
export const INSTALL_COMMAND = ['npm', 'ci', '--no-audit', '--no-fund']

/** Each version has a folder of its own, so a newer Studio never takes an older agent for the right one. */
const nameOf = (id: AgentId) => `${id}-${AGENTS[id].packages[0]!.split('@').at(-1)}`
export const programsFolder = () => join(studioHome(), 'programs')
const binOf = (id: AgentId, folder = join(programsFolder(), nameOf(id))) => join(folder, 'node_modules/.bin')

/** One of an agent's commands: the user's own if there is one, or else the one that Studio installed. */
export function findCommand(id: AgentId, command: string, path = process.env.PATH ?? ''): string | null {
  for (const folder of [...path.split(delimiter), binOf(id)]) {
    if (!isAbsolute(folder)) continue
    const file = join(folder, command)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return realpathSync.native(file)
    } catch {
      // Not here.
    }
  }
  return null
}

/**
 * Installs an agent into Studio's own folder. npm and the packages' own scripts run confined: they
 * write to the new folder and reach npm's registry, and nothing else. The folder counts only once everything is there.
 */
export async function installAgent(id: AgentId, { signal, local }: {
  signal?: AbortSignal
  /** For tests: a registry on this computer instead of the real one, and a list of what to take from it. */
  local?: { port: number; list: string }
} = {}): Promise<void> {
  const programs = programsFolder()
  const cache = join(studioHome(), 'npm', 'cache')
  await Promise.all([programs, cache].map((folder) => mkdir(folder, { recursive: true, mode: 0o700 })))
  // What a Studio that was killed left behind. Only one install of an agent runs at a time.
  for (const old of await readdir(programs)) if (old.startsWith(`.${id}-`)) await rm(join(programs, old), { recursive: true, force: true })
  const place = join(programs, `.${id}-${randomUUID()}`)
  await using temp = await mkdtempDisposable(join(tmpdir(), 'studio-job-'))
  const home = join(temp.path, 'home')
  try {
    await cp(local?.list ?? join(LISTS, id), place, { recursive: true })
    await mkdir(home)
    const policy = { workingCopy: place, agentHome: cache, tempDir: temp.path, readable: [], hosts: local ? [] : [REGISTRY], localPorts: local ? [local.port] : [] }
    const env = { HOME: home, npm_config_cache: cache, npm_config_update_notifier: 'false', ...SHORT_WAITS, ...(local && { npm_config_registry: `http://127.0.0.1:${local.port}/` }) }
    const { code, timedOut, output } = await runConfined(policy, INSTALL_COMMAND, { env, timeLimitMs: TIME_LIMIT_MS, signal })
    if (timedOut) throw new SetupError(`Installing ${AGENTS[id].name} took longer than ${TIME_LIMIT_MS / 60_000} minutes. Check your internet connection and try again.`)
    if (code !== 0) throw new SetupError(`${AGENTS[id].name} couldn't be installed. Check your internet connection and try again. npm said:\n${plainText(output).trim().slice(0, 600)}`)
    await assertComplete(id, place, cache, signal)
    await rm(join(programs, nameOf(id)), { recursive: true, force: true })
    await rename(place, join(programs, nameOf(id)))
  } finally {
    await rm(place, { recursive: true, force: true, maxRetries: 3 })
  }
  for (const old of await readdir(programs)) if (old.startsWith(`${id}-`) && old !== nameOf(id)) await rm(join(programs, old), { recursive: true, force: true }).catch(() => {})
}

/** npm can end well without the part for this computer, because it counts as optional. */
async function assertComplete(id: AgentId, place: string, cache: string, signal?: AbortSignal): Promise<void> {
  const { name, commands, proof } = AGENTS[id]
  const incomplete = () => new SetupError(`npm said that it installed ${name}, but it doesn't start. Try again.`)
  for (const command of commands) {
    try {
      accessSync(join(binOf(id, place), command), constants.X_OK)
    } catch {
      throw incomplete()
    }
  }
  if (!proof) return
  await using temp = await mkdtempDisposable(join(tmpdir(), 'studio-job-'))
  const [command, ...args] = proof
  const { code } = await runConfined({ workingCopy: place, agentHome: cache, tempDir: temp.path, readable: [], hosts: [], localPorts: [] }, [join(binOf(id, place), command!), ...args], { env: { HOME: temp.path }, timeLimitMs: 60_000, signal })
  if (code !== 0) throw incomplete()
}
