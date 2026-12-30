import { useEffect, useState } from 'preact/hooks'
import { eventsIn } from './read-events.ts'
import { isSecret, withSecret } from './secret.ts'
import type { Card, Lesson, ModelInfo, PageApp, Settings, SetupState } from './types.ts'

export interface Overview { apps: Card[]; defaults: Settings }
/** `lost`: trying again by itself. `ended`: Studio doesn't know this page any more, and wants a new address. */
export type Link = 'opening' | 'open' | 'lost' | 'ended'

/** Everything Studio says, as it changes. `app` is undefined until it arrives, and null when there's no such app. */
export function useStudio(id: string | null): { link: Link; home: Overview | null; app: PageApp | null | undefined } {
  const [link, setLink] = useState<Link>('opening')
  const [home, setHome] = useState<Overview | null>(null)
  const [app, setApp] = useState<{ id: string | null; state: PageApp | null } | null>(null)

  useEffect(() => follow(`/api/events${id === null ? '' : `?app=${encodeURIComponent(id)}`}`, setLink, (event, data) => {
    if (event === 'home') setHome(data)
    if (event === 'app') setApp({ id, state: data })
  }), [id])

  return { link, home, app: app && app.id === id ? app.state : undefined }
}

/**
 * Hears what happens for as long as the page is in view. Browsers keep only six connections to one address,
 * so tabs in the background would soon hold all of them. A tab that comes back gets the newest state at once.
 */
export function follow(path: string, setLink: (link: Link) => void, hear: (event: string, data: any) => void): () => void {
  let now = new AbortController()
  let again: ReturnType<typeof setTimeout> | undefined
  const listen = async ({ signal }: AbortController) => {
    try {
      const answer = await fetch(path, { headers: withSecret(), signal })
      if (answer.status === 403) return setLink('ended')
      if (!answer.ok || !answer.body) throw new Error(answer.statusText)
      setLink('open')
      for await (const { event, data } of eventsIn(answer.body)) hear(event, data)
    } catch {
      // Both an end and an error mean that nothing more comes.
    }
    if (signal.aborted) return
    setLink('lost')
    again = setTimeout(start, 2000)
  }
  const stop = () => {
    clearTimeout(again)
    now.abort()
  }
  const start = () => {
    stop()
    if (!document.hidden) void listen(now = new AbortController())
  }
  // Another tab opened a new address, which counts for this one too.
  const renewed = ({ key }: StorageEvent) => { if (isSecret(key)) start() }

  start()
  document.addEventListener('visibilitychange', start)
  addEventListener('storage', renewed)
  return () => {
    stop()
    document.removeEventListener('visibilitychange', start)
    removeEventListener('storage', renewed)
  }
}

/** Nobody can tell whether Studio got it. */
export class Unsure extends Error {}

/** Sends something to Studio. Throws an error with a message for the user. */
export async function tell<T = null>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let answer: Response
  try {
    answer = await fetch(path, { method, headers: withSecret(body === undefined ? {} : { 'content-type': 'application/json' }), ...(body !== undefined && { body: JSON.stringify(body) }) })
  } catch {
    throw new Unsure(method === 'GET' ? 'The connection to Studio is lost.' : 'The connection broke before Studio answered, so it may have got this or not. Look here again before you repeat it.')
  }
  const value = answer.status === 204 ? null : await answer.json().catch(() => null)
  if (!answer.ok) throw new Error(typeof value?.error === 'string' ? value.error : 'Studio couldn\'t do that.')
  return value as T
}

/** Asks again whenever `again` changes. Null until the answer is there. */
export function useAnswer<T>(path: string, again: unknown = null): { value: T | null; problem: string | null; reload(): Promise<void> } {
  const [value, setValue] = useState<T | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const reload = async () => {
    try {
      setValue(await tell<T>('GET', path))
      setProblem(null)
    } catch (error) {
      setProblem((error as Error).message)
    }
  }
  useEffect(() => void reload(), [path, again])
  return { value, problem, reload }
}

export const useModels = (again: unknown) => useAnswer<ModelInfo[]>('/api/models', again)
export const useLessons = () => useAnswer<{ lessons: Lesson[]; problem: string | null }>('/api/lessons')

export interface SetupAnswer { setup: SetupState | null; models: ModelInfo[] | null; problem: string | null; reload(): Promise<void> }

/** The models and what they still need. Asks each second while something runs, and again when the user comes back from elsewhere. */
export function useSetup(): SetupAnswer {
  const models = useAnswer<ModelInfo[]>('/api/models')
  // Null for good when Studio was started without it.
  const setup = useAnswer<SetupState>('/api/setup')
  const reload = async () => { await Promise.all([setup.reload(), models.reload()]) }
  const work = [...setup.value?.needs.map((need) => need.work) ?? [], ...setup.value?.models.map(({ plan }) => plan?.work ?? null) ?? []]
  const isBusy = work.some((each) => each?.is === 'running' || each?.is === 'elsewhere') || Boolean(setup.value?.models.some(({ tests }) => tests.fit?.isRunning || tests.escape?.isRunning))
  useEffect(() => {
    if (!isBusy) return
    const timer = setInterval(() => void setup.reload(), 1000)
    return () => {
      clearInterval(timer)
      void models.reload() // Whatever ended may have made a model ready.
    }
  }, [isBusy])
  useEffect(() => {
    const back = () => void reload()
    addEventListener('focus', back)
    return () => removeEventListener('focus', back)
  }, [])
  return { setup: setup.value, models: models.value, problem: models.problem, reload }
}
