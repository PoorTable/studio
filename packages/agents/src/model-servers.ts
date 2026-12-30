import { SetupError } from './setup-error.ts'

/** A model on this computer, and the program that runs it. */
export interface ModelServer {
  kind: 'ollama' | 'lmstudio'
  port: number
  /** As the server names it: `qwen3:8b`. */
  model: string
}

/** How many tokens a local model can take in. Null where its server doesn't say. */
export interface Context {
  /** As it's loaded right now. */
  loaded: number | null
  /** What the model was made for. No setting goes beyond it. */
  most: number | null
}

/** Everything Studio knows about one kind of server. */
interface ServerKind {
  label: string
  port: number
  /** The request for the list of models, of which a job sees only its own. */
  list: string
  /** The field in that list that holds a model's name. */
  nameField: string
  /** Requests that name a model and do nothing but use it or describe it. */
  aboutModel: string[]
  contextOf(server: ModelServer): Promise<Context>
  /** What the user can do to let a model take in more. */
  raiseContext(tokens: number): string
  /** The site that really runs a model, or null when it's this computer. */
  runsElsewhere(server: ModelServer): Promise<string | null>
}

interface OllamaList { models?: { name: string; context_length?: number; remote_host?: string }[] }
interface OllamaModel { model_info?: Record<string, unknown> }
interface LmStudioList { models?: { key: string; max_context_length?: number; loaded_instances?: { config?: { context_length?: number } }[] }[] }

export const MODEL_SERVERS: Record<ModelServer['kind'], ServerKind> = {
  ollama: {
    label: 'Ollama',
    port: 11434,
    list: 'GET /api/tags',
    nameField: 'name',
    aboutModel: ['POST /api/show', 'POST /v1/chat/completions'],
    async contextOf({ port, model }) {
      const [running, about] = await Promise.all([ask<OllamaList>(port, '/api/ps'), ask<OllamaModel>(port, '/api/show', { model })])
      const loaded = running?.models?.find(({ name }) => isSameModel(name, model))?.context_length ?? null
      // Named after the kind of model: `qwen3.context_length`.
      const most = Object.entries(about?.model_info ?? {}).find(([name]) => name.endsWith('.context_length'))?.[1]
      return { loaded, most: typeof most === 'number' ? most : null }
    },
    raiseContext: (tokens) => `raise the context length in Ollama's settings, or restart it with: OLLAMA_CONTEXT_LENGTH=${tokens} ollama serve`,
    // Ollama lists models that run in its cloud next to local ones, and passes the prompt on to them.
    async runsElsewhere({ port, model }) {
      const host = (await ask<OllamaList>(port, '/api/tags'))?.models?.find(({ name }) => isSameModel(name, model))?.remote_host
      if (host) return URL.parse(host)?.hostname ?? host
      // One that was never used before isn't listed yet.
      return /[:-]cloud$/.test(model) ? 'ollama.com' : null
    },
  },
  lmstudio: {
    label: 'LM Studio',
    port: 1234,
    list: 'GET /api/v1/models',
    nameField: 'key',
    aboutModel: ['POST /v1/chat/completions'],
    async contextOf({ port, model }) {
      const found = (await ask<LmStudioList>(port, '/api/v1/models'))?.models?.find(({ key }) => key === model)
      return { loaded: found?.loaded_instances?.[0]?.config?.context_length ?? null, most: found?.max_context_length ?? null }
    },
    raiseContext: () => 'raise the context length in LM Studio and load the model again.',
    runsElsewhere: async () => null,
  },
}

/** Finds the server for a model as people name it: `qwen3:8b` for Ollama, `lmstudio/qwen3-8b` for LM Studio. */
export function serverFor(name: string): ModelServer {
  const prefix = 'lmstudio/'
  const kind = name.startsWith(prefix) ? 'lmstudio' : 'ollama'
  return { kind, port: MODEL_SERVERS[kind].port, model: kind === 'lmstudio' ? name.slice(prefix.length) : name }
}

/** The name that `serverFor` finds it by. */
export function nameOf({ kind, model }: ModelServer): string {
  return kind === 'lmstudio' ? `lmstudio/${model}` : model
}

/** The models that a server on this computer has, as `serverFor` finds them. Null when it isn't running. */
export async function modelsOn(kind: ModelServer['kind'], port = MODEL_SERVERS[kind].port): Promise<string[] | null> {
  const { list, nameField } = MODEL_SERVERS[kind]
  const found = await ask<{ models?: Record<string, unknown>[] }>(port, list.split(' ')[1]!)
  if (!found) return null
  const names = (Array.isArray(found.models) ? found.models : []).map((model) => model?.[nameField])
  return names.filter((name) => typeof name === 'string').slice(0, 100).map((model) => nameOf({ kind, port, model }))
}

/** Ollama adds `:latest` to a name without a version. */
export function isSameModel(listed: unknown, asked: string): boolean {
  return listed === asked || listed === `${asked}:latest`
}

/** Throws a `SetupError` when the server would pass the project's text on to another computer. */
export async function assertRunsHere(server: ModelServer): Promise<void> {
  const site = await MODEL_SERVERS[server.kind].runsElsewhere(server)
  if (site) throw new SetupError(`${server.model} runs on ${site}, not on this computer. Choose a model that runs here.`)
}

/** Asks the server itself, not the gate: these are Studio's own questions. */
async function ask<T>(port: number, path: string, body?: object): Promise<T | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      signal: AbortSignal.timeout(3000), ...(body && { method: 'POST', body: JSON.stringify(body) }),
    })
    return response.ok ? (await response.json()) as T : null
  } catch {
    return null
  }
}
