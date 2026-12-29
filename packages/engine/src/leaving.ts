// What stays of the brief when the user leaves a part out, or changes the brief before everything is built.
import type { Brief, Requirement, TaskEvidence } from '@studio/project'
import type { AppRecord, TaskRecord } from './record.ts'
import { isSame } from './rules.ts'

export interface Leaving {
  /** The part itself and every other one that needs it, directly or not. */
  tasks: TaskRecord[]
  /** What they would have made true. */
  criteria: string[]
  brief: Brief
}

/** What happens when this part is left out. Null when nothing would be left of the app. */
export function leaving(record: AppRecord, id: string): Leaving | null {
  const tasks = partsWith(record, id)
  const brief = record.brief!
  const gone = new Set(tasks.flatMap(({ task }) => task.criteria))
  const criteria = brief.requirements.flatMap((each) => each.criteria).filter((each) => gone.has(each.id)).map(({ text }) => text)
  const built = builtRequirements(record)
  const requirements = brief.requirements.flatMap((now): Requirement[] => {
    if (!now.criteria.some((each) => gone.has(each.id))) return [now]
    // A change that isn't made leaves what it would have changed, and that works.
    const old = built.find((each) => each.id === now.id)
    const left = now.criteria.flatMap((each) => (gone.has(each.id) ? old?.criteria.filter((other) => other.id === each.id) ?? [] : [each]))
    return left.length > 0 ? [{ ...now, title: old?.title ?? now.title, text: old?.text ?? now.text, criteria: left }] : []
  })
  if (requirements.length === 0) return null
  return { tasks, criteria, brief: { ...brief, requirements, outOfScope: [...new Set([...brief.outOfScope, ...criteria])] } }
}

/** A finished part needs nothing that isn't finished. Every part comes after those that it needs. */
function partsWith({ tasks }: AppRecord, id: string): TaskRecord[] {
  const gone = new Set([id])
  for (const { task } of tasks) if (task.dependsOn.some((other) => gone.has(other))) gone.add(task.id)
  return tasks.filter(({ task }) => gone.has(task.id))
}

/** What is built of the brief, in the words that it was tested under. */
export function builtRequirements({ brief, before, tasks, earlier }: AppRecord): Requirement[] {
  const recent = tasks.slice(earlier).filter(({ evidence }) => evidence !== null)
  const isRecent = new Set(recent.flatMap(({ task }) => task.criteria))
  return brief!.requirements.flatMap((now) => {
    const old = before?.requirements.find((each) => isSame(each, now))
    const criteria = now.criteria.flatMap((criterion) => {
      if (isRecent.has(criterion.id)) return [criterion]
      const kept = old?.criteria.find(({ id }) => id === criterion.id)
      // Its test went when the brief said that a person judges it from now on.
      return kept && !(kept.test === 'browser' && criterion.test === 'by-hand') ? [kept] : []
    })
    if (criteria.length === 0) return []
    const isTested = recent.some(({ evidence }) => evidence!.words?.[now.id] === now.text)
    return [{ ...(isTested || !old ? now : old), criteria }]
  })
}

/** Those of these criteria that were last tested under another description, and so have to be tested again. */
export function stillOwed(criteria: string[], { requirements }: Brief, tasks: TaskRecord[]): string[] {
  const all = tasks.flatMap(({ evidence }) => evidence ?? []).toSorted((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))
  const newest = (id: string): TaskEvidence | undefined => all.find((each) => each.criteria.some((result) => result.id === id))
  return requirements.flatMap(({ id, text, criteria: own }) => own.filter((each) => criteria.includes(each.id) && newest(each.id)?.words?.[id] !== text)).map(({ id }) => id)
}
