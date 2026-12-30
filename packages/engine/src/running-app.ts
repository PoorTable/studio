import type { Action, AppState, AppSummary, CheckResult, Settings } from '@studio/project'
import { ActionError } from '@studio/project'
import { basename, join } from 'node:path'
import { eventFor } from './actions.ts'
import type { App } from './app.ts'
import type { Event, Happening } from './events.ts'
import { GitError } from './git.ts'
import { openJournal, type Journal } from './journal.ts'
import { isDone, nextStep, type Step } from './next.ts'
import type { Options } from './options.ts'
import { clean } from './packets.ts'
import { apply, recordOf, type AppRecord } from './record.ts'
import { openRepository } from './repository.ts'
import type { Sites } from './sites.ts'
import { perform } from './steps/index.ts'
import { stepOf, summary, view, type Around, type Now } from './view.ts'
import { openWorkshop } from './workshop.ts'

export type RunningApp = ReturnType<typeof openApp>

export interface Surroundings {
  options: Options
  sites: Sites
  around(): Around
  /** Tells whoever watches, and wakes the queue. */
  changed(id: string): void
}

/** The journal of an app, below its folder. */
export const JOURNAL = '.studio/journal.jsonl'

/** One app: its journal, the record that follows from it, and the step that runs now. */
export function openApp(folder: string, first: Happening | null, { options, sites, around, changed }: Surroundings) {
  const now = () => options.now?.() ?? new Date()
  const stamp = (happenings: Happening[]): Event[] => JSON.parse(JSON.stringify(happenings.map((each) => ({ ...each, at: now().toISOString() }))))

  let journal: Journal | null = null
  let broken: string | null = null
  let record: AppRecord
  try {
    journal = openJournal(join(folder, JOURNAL))
    const events = first ? stamp([first]) : journal.events
    if (first) journal.append(events)
    record = recordOf(events)
  } catch (error) {
    if (first) {
      journal?.close()
      throw new ActionError(`Studio can't start an app in ${folder}: ${(error as Error).message}`)
    }
    // Listed with what is wrong, because an app that silently disappears looks like lost work.
    broken = (error as Error).message
    record = recordOf(stamp([{ is: 'created', id: basename(folder), idea: basename(folder), settings: NO_SETTINGS }]))
  }
  const { id } = record
  const repository = openRepository(folder)
  const workshop = openWorkshop(join(options.home, 'work', id), repository, options.blueprint)
  const shownApp = { id, get record() { return record }, workshop }

  let step: Step | null = null
  let since: number | null = null
  let checks: CheckResult[] = []
  let stopping = new AbortController()
  let isChanged = false
  let comparing: Promise<void> | null = null

  /** What isn't on the disk hasn't happened. Without a journal, the app stops. */
  function append(...happenings: Happening[]): void {
    if (!journal || broken) throw new Error(broken ?? 'The journal is closed.')
    const events = stamp(happenings)
    try {
      journal.append(events)
    } catch (error) {
      broken = `Studio can't write to ${join(folder, JOURNAL)}: ${(error as Error).message}. Start Studio again once this is fixed.`
      changed(id)
      throw error
    }
    for (const event of events) apply(record, event)
    if (!isDone(record)) isChanged = false // Studio looks at the project before every step.
    sites.update(shownApp)
    changed(id)
  }

  const next = (): Step | null => (broken ? null : nextStep(record, options.isCloud))

  /** Does the next step. Never throws: a problem ends up in the journal, where the user sees it. */
  async function run(): Promise<void> {
    step = next()
    if (!step) return
    ;[since, checks, stopping] = [now().getTime(), [], new AbortController()]
    changed(id)
    let hasMoved = false
    const app: App = {
      options, folder, record, repository, workshop, signal: stopping.signal, now,
      append(...happenings) {
        append(...happenings)
        hasMoved = true
      },
      showChecks(results) {
        checks = results
        changed(id)
      },
    }
    try {
      await perform(app, step)
      if (!hasMoved && !stopping.signal.aborted) throw new Error("This step didn't get anywhere.")
    } catch (error) {
      if (!stopping.signal.aborted) hold(error as Error)
    } finally {
      ;[step, since, checks] = [null, null, []]
      changed(id)
    }
  }

  function hold(error: Error): void {
    if (broken) return
    const detail = error instanceof GitError ? error.message : `Studio can't go on: ${error.message}`
    try {
      append({ is: 'held', for: 'problem', detail: clean(detail).slice(0, 4000), unit: null })
    } catch {
      // Now it's broken, which the state shows.
    }
  }

  function act(action: Action): void {
    if (broken) throw new ActionError(broken)
    append(eventFor(record, action))
    // Whatever still runs was for the old brief.
    const isForOldBrief = action.do === 'change'
    const isForbidden = step?.do === 'job' && record.settings.localOnly && options.isCloud(step.model)
    if (action.do === 'pause' || isForOldBrief || isForbidden) stopping.abort()
  }

  /** Finds out whether a finished app is still what was checked. Changes nothing. */
  function compare(): Promise<void> {
    const { commit } = record
    if (broken || step || !commit || !isDone(record)) return Promise.resolve()
    // A project that can't be compared isn't known to be what was checked either.
    comparing ??= repository.differsFrom(commit).catch(() => true).then((differs) => {
      comparing = null
      if (!journal || differs === isChanged || record.commit !== commit || !isDone(record)) return
      isChanged = differs
      changed(id)
    })
    return comparing
  }

  const nowOf = (): Now => ({ folder, step, since, checks, broken, changed: isChanged, preview: sites.previewOf(id), lookPages: sites.lookPagesOf(id) })

  return {
    id, folder, next, run, act,
    /** The user is likely to be waiting at the screen. */
    isTalking: () => ['questions', 'brief', 'look'].includes(stepOf(record)),
    state: (): AppState => view(record, nowOf(), around()),
    summary: (): AppSummary => summary(record, nowOf(), around()),
    /** Undefined when the journal can't be read, because nobody knows then what the user chose. */
    lessonSwitches: () => (broken ? undefined : { localOnly: record.settings.localOnly, shareLessons: record.settings.shareLessons }),
    /** Someone looks at the app. */
    glance() {
      if (broken) return
      sites.glance(shownApp)
      void compare()
    },
    compare,
    /** Before the first step: removes what an earlier run left. */
    async clear() {
      await comparing
      await workshop.clear()
    },
    failed(detail: string) { hold(new Error(detail)) },
    stop: () => stopping.abort(),
    close() {
      journal?.close()
      journal = null
    },
  }
}

const NO_SETTINGS: Settings = {
  models: { questions: [], design: [], planning: [], tests: [], building: [] }, localOnly: true, shareLessons: false, limits: { costUsd: null, minutes: null, attempts: 3 },
}
