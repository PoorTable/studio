import type { Blueprint, RunningSite } from '@studio/project'
import { isLookOpen } from './next.ts'
import type { AppRecord } from './record.ts'
import type { Workshop } from './workshop.ts'

/** Each one is a server of its own, and a small computer has to run a model as well. */
const MOST_APPS = 3
const ANSWER_WITHIN_MS = 60_000

type Kind = 'look' | 'preview'
interface Shown { id: string; record: AppRecord; workshop: Workshop }
interface Wanted { key: string; commit: string; look: AppRecord['look'] }
interface Slot {
  key: string
  shown: { url: string; pages: string[] } | null
  /** Shown until this one answers. */
  before: Slot | undefined
  stopping: AbortController
}

export type Sites = ReturnType<typeof openSites>

/** Runs the website as built so far, and the looks to choose from. Shows nothing rather than something broken. */
export function openSites(blueprint: Blueprint, on: { change(id: string): void; failed(id: string, kind: Kind, detail: string): void }) {
  const slots = new Map<string, Slot>()
  /** Apps with sites, the one that nothing has happened to for longest first. */
  let active: string[] = []
  const known = new Set<string>()
  const running = new Set<Promise<void>>()
  let closed = false

  /** Something happened to this app, so it's worth showing. */
  function update(app: Shown): void {
    if (closed) return
    known.add(app.id)
    active = [...active.filter((id) => id !== app.id), app.id]
    while (active.length > MOST_APPS) stop(active.shift()!)
    for (const kind of ['look', 'preview'] as const) {
      const name = `${app.id}/${kind}`
      const [slot, wanted] = [slots.get(name), wantedBy(app.record)[kind]]
      if (slot?.key === wanted?.key) continue
      if (wanted) slots.set(name, start(app, kind, wanted, slot))
      else end(name)
    }
  }

  /** Someone looks at this app. Only starts what never ran, so two pages can't keep replacing each other's sites. */
  function glance(app: Shown): void {
    if (!known.has(app.id)) update(app)
  }

  function start(app: Shown, kind: Kind, wanted: Wanted, last: Slot | undefined): Slot {
    const before = last?.shown ? last : last?.before
    if (last && last !== before) {
      last.before = undefined
      last.stopping.abort()
    }
    const slot: Slot = { key: wanted.key, shown: null, before, stopping: new AbortController() }
    const done = run(app, kind, wanted, slot).finally(() => running.delete(done))
    running.add(done)
    return slot
  }

  async function run({ id, workshop }: Shown, kind: Kind, { commit, look }: Wanted, slot: Slot): Promise<void> {
    const { signal } = slot.stopping
    const dropBefore = () => {
      slot.before?.stopping.abort()
      slot.before = undefined
    }
    let copy: string | undefined
    let site: RunningSite | undefined
    try {
      copy = await workshop.copy(kind, commit, { packages: commit, signal })
      const paths = kind === 'look' ? await blueprint.addLookPages(copy, look!.proposal) : []
      site = await blueprint.serve(copy, 'dev', signal)
      await assertAnswers(`${site.url}${paths[0] ?? '/'}`, signal)
      signal.throwIfAborted()
      slot.shown = { url: site.url, pages: paths.map((path) => site!.url + path) }
      dropBefore()
      on.change(id)
      await Promise.race([site.ended, aborted(signal)])
    } catch (error) {
      if (!signal.aborted) on.failed(id, kind, (error as Error).message)
    } finally {
      dropBefore()
      slot.shown = null
      if (!signal.aborted) on.change(id)
      await site?.stop().catch(() => {})
      if (copy) await workshop.remove(copy)
    }
  }

  function end(name: string): void {
    const slot = slots.get(name)
    slots.delete(name)
    slot?.before?.stopping.abort()
    slot?.stopping.abort()
  }

  function stop(id: string): void {
    end(`${id}/look`)
    end(`${id}/preview`)
    on.change(id)
  }

  const shownIn = (name: string) => slots.get(name)?.shown ?? slots.get(name)?.before?.shown

  return {
    update, glance,
    previewOf: (id: string) => shownIn(`${id}/preview`)?.url ?? null,
    lookPagesOf: (id: string) => shownIn(`${id}/look`)?.pages ?? [],
    async close(): Promise<void> {
      closed = true
      for (const name of [...slots.keys()]) end(name)
      await Promise.all(running)
    },
  }
}

/** What an app has to show, by what would make it look different. */
function wantedBy(record: AppRecord): Partial<Record<Kind, Wanted>> {
  const { look, commit, shown, hold } = record
  const isChoosing = isLookOpen(record) && look!.approved === null && !hold && commit !== null
  return {
    ...(isChoosing && { look: { key: JSON.stringify([commit, look!.proposal]), commit, look } }),
    ...(shown !== null && { preview: { key: shown, commit: shown, look: null } }),
  }
}

/** Any answer below 500 counts. The rest is the user's to judge. */
async function assertAnswers(url: string, signal: AbortSignal): Promise<void> {
  const answer = await fetch(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(ANSWER_WITHIN_MS)]) })
  await answer.body?.cancel()
  if (answer.status >= 500) throw new Error(`The page answers with an error (${answer.status}).`)
}

function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => (signal.aborted ? resolve() : signal.addEventListener('abort', () => resolve(), { once: true })))
}
