import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, sep } from 'node:path'
import { closestSafe, nodePaths, studioHome } from './home.ts'
import type { ModelServer } from './gate.ts'
import type { Launch, LocalModel } from './run-job.ts'
import { SetupError } from './setup-error.ts'

export type ModelId = 'claude' | 'chatgpt' | 'deepseek' | 'local'

/** What people need to know about a model. */
export interface ModelEntry {
  id: ModelId
  label: string
  /** Who receives the project's text. Null when it stays on this computer. */
  company: string | null
  command: string[]
  install: string
  /** The vendor's own sign-in command, where a plan can be used instead of a key. */
  signIn: string[] | null
  /** Where that command saves the sign-in, inside HOME. */
  signInFile?: string
  suggestedEnv: string | null
  /** The agent runs a server of its own on this computer, and can't start without it. */
  ownServers?: boolean
}

const OPENCODE = { command: ['opencode', 'acp'], install: 'npm install -g @opencode/cli@2.6.7', ownServers: true }

export const MODELS: Record<ModelId, ModelEntry> = {
  claude: {
    id: 'claude', label: 'Claude', company: 'Anthropic',
    command: ['claude-agent-acp'],
    install: 'npm install -g @agentclientprotocol/claude-agent-acp@0.120.1',
    signIn: null, suggestedEnv: 'ANTHROPIC_API_KEY',
  },
  chatgpt: {
    id: 'chatgpt', label: 'ChatGPT', company: 'OpenAI',
    command: ['codex-acp'],
    install: 'npm install -g @agentclientprotocol/codex-acp@2.18.0 @openai/codex@0.180.0',
    signIn: ['codex', 'login'], signInFile: '.codex/auth.json', suggestedEnv: 'OPENAI_API_KEY',
  },
  deepseek: { id: 'deepseek', label: 'DeepSeek', company: 'DeepSeek', ...OPENCODE, signIn: null, suggestedEnv: 'DEEPSEEK_API_KEY' },
  local: { id: 'local', label: 'Local model', company: null, ...OPENCODE, signIn: null, suggestedEnv: null },
}

export interface LaunchOptions {
  /** Names of variables to pass on, such as `DEEPSEEK_API_KEY`. */
  passEnv: string[]
  localModel?: string
  env?: NodeJS.ProcessEnv
  studioHome?: string
}

/** Works out how to start the agent for a model, or says what is missing. */
export function launchFor(id: ModelId, options: LaunchOptions): Launch {
  const env = options.env ?? process.env
  const { command: [name, ...args], install, label, ownServers } = MODELS[id]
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
  const program = findProgram(name!, env.PATH)
  if (!program) throw new SetupError(`${label} needs a program that isn't installed. Install it with: ${install}`)
  return {
    // The real file, because the sandbox can't follow a link inside a private folder.
    command: [program, ...args],
    env: { ...access.env, ...passed },
    secrets: Object.values(passed),
    readable: [programFolder(program), ...nodePaths(realpathSync.native(process.execPath), homedir())],
    hosts: access.hosts.map((host) => `${host}:443`),
    localModel: access.localModel,
    ownServers,
    agentHome: join(options.studioHome ?? studioHome(), 'agents', id),
    agentModel: access.agentModel,
  }
}

interface Access {
  hosts: string[]
  localModel?: LocalModel
  agentModel?: string
  env: Record<string, string>
}

const PORTS: Record<ModelServer['kind'], number> = { ollama: 11434, lmstudio: 1234 }

function accessFor(id: ModelId, localModel: string | undefined, passEnv: string[]): Access {
  switch (id) {
    case 'claude':
      return { hosts: ['api.anthropic.com'], env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } }
    case 'chatgpt': {
      const usesKey = passEnv.includes('OPENAI_API_KEY') || passEnv.includes('CODEX_API_KEY')
      return {
        hosts: ['chatgpt.com', 'auth.openai.com', 'api.openai.com'],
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
      return { hosts: ['api.deepseek.com'], agentModel: 'deepseek/deepseek-v4-pro', env: {} }
    case 'local': {
      if (!localModel) throw new SetupError('Say which local model to use, for example: --model qwen3:8b')
      const kind = localModel.startsWith('lmstudio/') ? 'lmstudio' : 'ollama'
      const model = kind === 'lmstudio' ? localModel.slice('lmstudio/'.length) : localModel
      return {
        hosts: [],
        localModel: {
          kind, model, port: PORTS[kind],
          env: (gateUrl) => ({ OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { [kind]: { options: { baseURL: `${gateUrl}/v1` } } } }) }),
        },
        agentModel: `${kind}/${model}`,
        env: {},
      }
    }
  }
}

function findProgram(name: string, path = ''): string | null {
  for (const folder of path.split(delimiter)) {
    if (!isAbsolute(folder)) continue
    const file = join(folder, name)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return realpathSync.native(file)
    } catch {
      // Not here.
    }
  }
  return null
}

/** Everything the program needs to load: the packages next to it, or its own folder. */
function programFolder(program: string): string {
  const parts = program.split(sep)
  const packages = parts.indexOf('node_modules')
  const folder = packages === -1 ? dirname(program) : parts.slice(0, packages + 1).join(sep)
  return closestSafe([folder, program], homedir())
}
