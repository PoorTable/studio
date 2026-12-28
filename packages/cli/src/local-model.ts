interface OllamaReply { models?: { name: string; context_length?: number }[] }
interface LmStudioReply { models?: { key: string; loaded_instances?: { config?: { context_length?: number } }[] }[] }

const OLLAMA = 'http://127.0.0.1:11434'
const LM_STUDIO = 'http://127.0.0.1:1234'

/**
 * How many tokens a local model can take in right now, or null if its server doesn't say.
 * `model` is the agent's name for it: `ollama/qwen3:8b` or `lmstudio/google/gemma`.
 */
export async function loadedContext(model: string, base?: string): Promise<number | null> {
  const [server, ...rest] = model.split('/')
  const name = rest.join('/')
  if (server === 'lmstudio') {
    const reply = await get<LmStudioReply>(`${base ?? LM_STUDIO}/api/v1/models`)
    const loaded = reply?.models?.find(({ key }) => key === name)?.loaded_instances
    return loaded?.[0]?.config?.context_length ?? null
  }
  const reply = await get<OllamaReply>(`${base ?? OLLAMA}/api/ps`)
  return reply?.models?.find((running) => running.name === name || running.name === `${name}:latest`)?.context_length ?? null
}

async function get<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) })
    return response.ok ? (await response.json()) as T : null
  } catch {
    return null
  }
}
