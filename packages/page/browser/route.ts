import { useEffect, useState } from 'preact/hooks'

export const TABS = ['brief', 'look', 'preview', 'tests'] as const
export type Tab = (typeof TABS)[number]

export type Route =
  | { page: 'home'; fresh: boolean }
  | { page: 'app'; id: string; tab: Tab | null }
  /** `setup` is the model that the user sets up, or '' for none in particular. */
  | { page: 'models'; id: string | null; setup: string | null }
  | { page: 'lessons' }

export const appLink = (id: string, tab?: Tab) => `#/apps/${encodeURIComponent(id)}${tab ? `/${tab}` : ''}`
export const modelsLink = (id?: string) => `#/models${id === undefined ? '' : `/${encodeURIComponent(id)}`}`

export const setupLink = (model = '') => `#/setup/${encodeURIComponent(model)}`

export function readRoute(hash: string): Route {
  const [page, id, tab] = hash.replace(/^#\/?/, '').split('/').map((part) => {
    try { return decodeURIComponent(part) } catch { return '' }
  })
  if (page === 'apps' && id) return { page: 'app', id, tab: TABS.find((each) => each === tab) ?? null }
  if (page === 'models') return { page: 'models', id: id || null, setup: null }
  if (page === 'setup') return { page: 'models', id: null, setup: id ?? '' }
  if (page === 'lessons') return { page: 'lessons' }
  return { page: 'home', fresh: page === 'new' }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => readRoute(location.hash))
  useEffect(() => {
    const change = () => setRoute(readRoute(location.hash))
    addEventListener('hashchange', change)
    // It may have changed before this began to listen.
    change()
    return () => removeEventListener('hashchange', change)
  }, [])
  return route
}
