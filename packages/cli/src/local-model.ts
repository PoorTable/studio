import type { ModelServer } from '@studio/agents'

interface OllamaReply { models?: { name: string; context_length?: number }[] }
interface OllamaTags { models?: { name: string; remote_host?: string }[] }
interface OllamaModel { model_info?: Record<string, unknown> }
interface LmStudioReply { models?: { key: string; max_context_length?: number; loaded_instances?: { config?: { context_length?: number } }[] }[] }

/** Coding tools need this much, by Ollama's own advice. */
const BUILDING_CONTEXT = 64_000

/** How many tokens a local model can take in. Null where its server doesn't say. */
export interface Context {
  /** As it's loaded right now. */
  loaded: number | null
  /** What the model was made for. No setting goes beyond it. */
  most: number | null
}

export async function contextOf({ kind, port, model }: ModelServer): Promise<Context> {
  if (kind === 'lmstudio') {
    const found = (await ask<LmStudioReply>(port, '/api/v1/models'))?.models?.find(({ key }) => key === model)
    return { loaded: found?.loaded_instances?.[0]?.config?.context_length ?? null, most: found?.max_context_length ?? null }
  }
  const [running, about] = await Promise.all([ask<OllamaReply>(port, '/api/ps'), ask<OllamaModel>(port, '/api/show', { model })])
  // Named after the kind of model: `qwen3.context_length`.
  const most = Object.entries(about?.model_info ?? {}).find(([name]) => name.endsWith('.context_length'))?.[1]
  return { loaded: named(running?.models, model)?.context_length ?? null, most: typeof most === 'number' ? most : null }
}

/** Whether a model takes in enough to build with, and what the user can do if it doesn't. */
export function buildingAdvice(kind: ModelServer['kind'], { loaded, most }: Context): { canBuild: boolean; warning: string | null } {
  const count = (tokens: number) => tokens.toLocaleString('en-US')
  const raiseTo = (tokens: number) => kind === 'lmstudio'
    ? 'raise the context length in LM Studio and load the model again.'
    : `restart Ollama with: OLLAMA_CONTEXT_LENGTH=${tokens} ollama serve`
  if (most !== null && most < BUILDING_CONTEXT) {
    const tooSmall = `This model takes in at most ${count(most)} tokens. Building needs at least ${count(BUILDING_CONTEXT)}, so choose another model for building.`
    const more = loaded !== null && loaded < most
      ? ` It has ${count(loaded)} now. To give it all of them for other steps, which takes more memory, ${raiseTo(most)}`
      : ''
    return { canBuild: false, warning: tooSmall + more }
  }
  if (loaded === null) {
    return { canBuild: true, warning: `Studio couldn't find out this model's context size. Building needs at least ${count(BUILDING_CONTEXT)} tokens.` }
  }
  if (loaded >= BUILDING_CONTEXT) return { canBuild: true, warning: null }
  const advice = raiseTo(BUILDING_CONTEXT)
  return {
    canBuild: false,
    warning: `Context is ${count(loaded)} tokens. Building needs at least ${count(BUILDING_CONTEXT)}. ${advice[0]!.toUpperCase()}${advice.slice(1)}`,
  }
}

/**
 * The site that really runs this model, or null when it's this computer. Ollama lists models that
 * run in its cloud next to local ones, and passes the prompt on to them.
 */
export async function runsElsewhere({ kind, port, model }: ModelServer): Promise<string | null> {
  if (kind !== 'ollama') return null
  const host = named((await ask<OllamaTags>(port, '/api/tags'))?.models, model)?.remote_host
  if (host) return URL.parse(host)?.hostname ?? host
  // One that was never used before isn't listed yet.
  return /[:-]cloud$/.test(model) ? 'ollama.com' : null
}

function named<T extends { name: string }>(models: T[] | undefined, name: string): T | undefined {
  return models?.find((entry) => entry.name === name || entry.name === `${name}:latest`)
}

/** Asks the server itself, not the gate: this is Studio's own question. */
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
