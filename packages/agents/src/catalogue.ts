import { isInside } from '@studio/boundary'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { studioHome } from './home.ts'
import { serverFor } from './model-servers.ts'
import { AGENTS, findCommand, type AgentId } from './programs.ts'
import type { Launch } from './run-job.ts'
import { SetupError } from './setup-error.ts'

export type ModelId = 'claude' | 'chatgpt' | 'deepseek' | 'local'

/** What people need to know about a model. */
export interface ModelEntry {
  id: ModelId
  label: string
  /** Who receives the project's text. Null when it stays on this computer. */
  company: string | null
  /** The program that runs it. */
  agent: AgentId
  command: readonly string[]
  /** The vendor's own sign-in command, where a plan can be used instead of a key. */
  signIn: {
    command: string[]
    /** Where it saves the sign-in, inside HOME. */
    file: string
    /** Where the vendor's own page lies. */
    site: string
    /** Variables that would lead it to the user's own settings and sign-in. */
    ownVariables: RegExp
  } | null
  suggestedEnv: string | null
  /** Where the user makes a key. */
  keyPage: string | null
  /** The agent runs a server of its own on this computer, and can't start without it. */
  ownServers?: boolean
  /** The agent's own variable for its temporary folder, if it doesn't go by TMPDIR. */
  tempVariable?: string
}

const OPENCODE = { agent: 'opencode', command: ['opencode', 'acp'], ownServers: true } as const satisfies Partial<ModelEntry>

export const MODELS: Record<ModelId, ModelEntry> = {
  claude: {
    id: 'claude', label: 'Claude', company: 'Anthropic',
    agent: 'claude', command: ['claude-agent-acp'],
    tempVariable: 'CLAUDE_CODE_TMPDIR', // On macOS it would use /tmp, which is closed to jobs.
    signIn: null, suggestedEnv: 'ANTHROPIC_API_KEY', keyPage: 'https://platform.claude.com/settings/keys',
  },
  chatgpt: {
    id: 'chatgpt', label: 'ChatGPT', company: 'OpenAI',
    agent: 'codex', command: ['codex-acp'],
    signIn: { command: ['codex', 'login'], file: '.codex/auth.json', site: 'https://auth.openai.com/', ownVariables: /^(CODEX|OPENAI)_/ },
    suggestedEnv: 'OPENAI_API_KEY', keyPage: 'https://platform.openai.com/api-keys',
  },
  deepseek: { id: 'deepseek', label: 'DeepSeek', company: 'DeepSeek', ...OPENCODE, signIn: null, suggestedEnv: 'DEEPSEEK_API_KEY', keyPage: 'https://platform.deepseek.com/api_keys' },
  local: { id: 'local', label: 'Local model', company: null, ...OPENCODE, signIn: null, suggestedEnv: null, keyPage: null },
}

export interface LaunchOptions {
  /** Names of variables to pass on, such as `DEEPSEEK_API_KEY`. */
  passEnv: string[]
  localModel?: string
  env?: NodeJS.ProcessEnv
}

/** Works out how to start the agent for a model, or says what is missing. */
export function launchFor(id: ModelId, options: LaunchOptions): Launch {
  const env = options.env ?? process.env
  const { command: [, ...args], ownServers, tempVariable } = MODELS[id]
  const program = programFor(id, env) // First, because without it nothing else matters.
  const passed = Object.fromEntries(options.passEnv.map((variable) => {
    const value = env[variable]
    // Someone may have typed the key itself, so repeat only what looks like a name.
    if (!value && !/^[A-Z][A-Z0-9_]*$/.test(variable)) {
      throw new SetupError(`--pass-env takes the name of a variable, such as ${MODELS[id].suggestedEnv ?? 'DEEPSEEK_API_KEY'}, not the key itself.`)
    }
    if (!value) throw new SetupError(`${variable} isn't set in this terminal.`)
    return [variable, value]
  }))
  const access = accessFor(id, options.localModel, options.passEnv)
  return {
    ...access,
    // The real file, because the sandbox can't follow a link inside a private folder.
    command: [program, ...args],
    env: { ...access.env, ...passed },
    secrets: Object.values(passed),
    readable: [programFolder(program)],
    ownServers,
    tempVariable,
    agentHome: agentHomeFor(id),
  }
}

/** Where a model's agent keeps its own files and its sign-in. */
export function agentHomeFor(id: ModelId): string {
  return join(studioHome(), 'agents', id)
}

/** Finds a model's agent, or says how to install it. */
export function programFor(id: ModelId, env: NodeJS.ProcessEnv = process.env): string {
  const { agent, command } = MODELS[id]
  const program = findCommand(agent, command[0]!, env.PATH)
  if (!program) throw notInstalled(id)
  return program
}

export function notInstalled(id: ModelId): SetupError {
  const { label, agent } = MODELS[id]
  return new SetupError(`${label} needs a program that isn't installed. Install it with: npm install -g ${AGENTS[agent].packages.join(' ')}`)
}

type Access = Pick<Launch, 'env' | 'hosts' | 'localModel' | 'agentModel'>

function accessFor(id: ModelId, localModel: string | undefined, passEnv: string[]): Access {
  switch (id) {
    case 'claude':
      return { hosts: ['api.anthropic.com:443'], env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } }
    case 'chatgpt': {
      const usesKey = passEnv.includes('OPENAI_API_KEY') || passEnv.includes('CODEX_API_KEY')
      return {
        hosts: ['chatgpt.com:443', 'auth.openai.com:443', 'api.openai.com:443'],
        env: {
          // Codex would start a sandbox of its own, which can fail inside this one.
          CODEX_ACP_EXTERNAL_SANDBOX: 'true',
          INITIAL_AGENT_MODE: 'external-sandbox',
          NO_BROWSER: '1',
          ...(usesKey && { DEFAULT_AUTH_REQUEST: JSON.stringify({ methodId: 'api-key' }) }),
        },
      }
    }
    case 'deepseek':
      return { hosts: ['api.deepseek.com:443'], agentModel: 'deepseek/deepseek-v4-pro', env: {} }
    case 'local': {
      if (!localModel) throw new SetupError('Say which local model to use, for example: --model qwen3:8b')
      const server = serverFor(localModel)
      return {
        hosts: [],
        localModel: {
          ...server,
          env: (gateUrl) => ({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { [server.kind]: { options: { baseURL: `${gateUrl}/v1` } } } }) }),
        },
        agentModel: `${server.kind}/${server.model}`,
        env: {},
      }
    }
  }
}

/** Everything the program needs to load: the packages next to it, or its own folder. */
function programFolder(program: string): string {
  const parts = program.split(sep)
  const packages = parts.indexOf('node_modules')
  const folder = packages === -1 ? dirname(program) : parts.slice(0, packages + 1).join(sep)
  // Opening a folder that holds the home folder would open everything.
  return isInside(homedir(), [folder]) ? program : folder
}
