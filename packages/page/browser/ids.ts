// New requirements get ids that nothing had before. Under an old one, results of something else would seem to be about them.
import type { AppState, Brief } from './types.ts'

export const idsIn = ({ requirements }: Brief): string[] => requirements.flatMap(({ id, criteria }) => [id, ...criteria.map((each) => each.id)])

/** Every id that shows in an app's state. */
export function idsOf({ brief, tasks }: Pick<AppState, 'brief' | 'tasks'>): string[] {
  return [...(brief ? idsIn(brief) : []), ...tasks.flatMap(({ evidence }) => [...(evidence?.criteria.map(({ id }) => id) ?? []), ...Object.keys(evidence?.words ?? {})])]
}

const highest = (used: string[], form: RegExp) => Math.max(0, ...used.map((id) => Number(form.exec(id)?.[1] ?? 0)))

export const nextRequirement = (used: string[]) => `R${highest(used, /^R(\d+)(?:\.|$)/) + 1}`
export const nextCriterion = (requirement: string, used: string[]) => `${requirement}.${highest(used, new RegExp(`^${requirement}\\.(\\d+)$`)) + 1}`
