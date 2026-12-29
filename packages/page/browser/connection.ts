import { useEffect, useState } from 'preact/hooks'
import type { Card, Lesson, ModelInfo, PageApp, Settings } from './types.ts'

export interface Overview { apps: Card[]; defaults: Settings }
/** `lost`: trying again by itself. `ended`: this Studio is gone, and a new one wants a new address. */
export type Link = 'opening' | 'open' | 'lost' | 'ended'

/** Everything Studio says, as it changes. `app` is undefined until it arrives, and null when there's no such app. */
export function useStudio(id: string | null): { link: Link; home: Overview | null; app: PageApp | null | undefined } {
  const [link, setLink] = useState<Link>('opening')
  const [home, setHome] = useState<Overview | null>(null)
  const [app, setApp] = useState<{ id: string | null; state: PageApp | null } | null>(null)

  useEffect(() => {
    const events = new EventSource(`/api/events${id === null ? '' : `?app=${encodeURIComponent(id)}`}`)
    events.onopen = () => setLink('open')
    events.onerror = () => setLink(events.readyState === EventSource.CLOSED ? 'ended' : 'lost')
    events.addEventListener('home', ({ data }) => setHome(JSON.parse(data)))
    events.addEventListener('app', ({ data }) => setApp({ id, state: JSON.parse(data) }))
    return () => events.close()
  }, [id])

  return { link, home, app: app && app.id === id ? app.state : undefined }
}

/** Sends something to Studio. Throws an error with a message for the user. */
export async function tell<T = null>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let answer: Response
  try {
    answer = await fetch(path, { method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
  } catch {
    throw new Error('Studio didn\'t get that, because the connection is lost. Nothing was changed.')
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
