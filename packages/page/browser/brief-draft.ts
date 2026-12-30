// The user's changes to a brief, from the first letter until they're sent or thrown away.
import { idsOf } from './ids.ts'
import { read, write } from './stored.ts'
import type { AppState, Brief } from './types.ts'

/** The brief as the form holds it. Lists with one line for each entry are one text there. */
export interface Form { brief: Brief; assumptions: string; outOfScope: string }

export interface BriefDraft {
  /** The brief that the changes were made to. */
  from: Brief
  /** With the changes that the user is done with, but hasn't sent. */
  kept: Brief | null
  /** What the open form holds. */
  form: Form | null
}

const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean)

export const formOf = (brief: Brief): Form => ({ brief, assumptions: brief.assumptions.join('\n'), outOfScope: brief.outOfScope.join('\n') })

export function asBrief({ brief, assumptions, outOfScope }: Form): Brief {
  return {
    ...brief,
    name: brief.name?.trim() || null,
    requirements: brief.requirements.map((each) => ({ ...each, text: each.text.trim() || each.title })),
    assumptions: lines(assumptions), outOfScope: lines(outOfScope),
  }
}

/** A brief as the form would give it back when nothing was changed. */
export const tidied = (brief: Brief) => asBrief(formOf(brief))

/** The brief with all of the user's changes. */
export const versionOf = ({ from, kept, form }: BriefDraft): Brief => (form ? asBrief(form) : (kept ?? from))

const inOrder = (value: unknown): unknown => (Array.isArray(value) ? value.map(inOrder)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, each]) => [name, inOrder(each)])) : value)
export const sameBrief = (a: Brief, b: Brief) => JSON.stringify(inOrder(a)) === JSON.stringify(inOrder(b))

/** Where unsent changes stand. `later`: Studio can't take them at the moment. */
export type DraftStanding = 'none' | 'fits' | 'later' | 'changed' | 'approved-without'

export function standingOf(draft: BriefDraft | null, { step, waiting, brief }: Pick<AppState, 'step' | 'waiting' | 'brief'>): DraftStanding {
  if (!draft || !brief) return 'none'
  const fits = waiting?.for === 'brief' && sameBrief(draft.from, brief)
  // A form that was only opened stays open, but nothing would be lost with it.
  if (sameBrief(tidied(versionOf(draft)), tidied(brief)) && !(fits && draft.form)) return 'none'
  if (step !== 'questions' && step !== 'brief') return 'approved-without'
  if (fits) return 'fits'
  return sameBrief(draft.from, brief) ? 'later' : 'changed'
}

const draftName = (app: string) => `studio-brief:${app}`
export const readDraft = (app: string) => read<BriefDraft>(draftName(app))
export const writeDraft = (app: string, draft: BriefDraft | null) => write(draftName(app), draft)
/** Whether a change in another tab was about this draft. */
export const isDraftOf = (app: string, name: string | null) => name === draftName(app)

/** Every id that this app used, as far as this browser saw it. A removed requirement leaves the state, but not this list. */
export function usedIds(app: Pick<AppState, 'id' | 'brief' | 'tasks'>): string[] {
  const name = `studio-ids:${app.id}`
  const before = read<string[]>(name) ?? []
  const all = [...new Set([...before, ...idsOf(app)])]
  if (all.length > before.length) write(name, all)
  return all
}
