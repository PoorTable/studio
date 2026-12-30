// What the formats can't say about a brief and a plan. The messages go to whoever wrote them.
import type { Architecture, Brief, Plan, Requirement, Task } from '@studio/project'

const MOST_CRITERIA = 5
const MOST_FILES = 6

/** Whether a requirement still is what it was, maybe in other words. An id can come back for something else. */
export function isSame(old: Requirement, now: Requirement): boolean {
  return old.id === now.id && (old.title === now.title || old.text === now.text)
}

/** The criteria that still have to be built: all of them, or those that a change adds or rewrites. */
export function openCriteria(before: Brief | null, brief: Brief): Requirement['criteria'] {
  const kept = before?.requirements.filter((old) => brief.requirements.some((now) => isSame(old, now))) ?? []
  const known = new Map(kept.flatMap(({ criteria }) => criteria).map((each) => [each.id, each]))
  return brief.requirements.flatMap(({ criteria }) => criteria).filter(({ id, text, test }) => {
    const old = known.get(id)
    return old?.text !== text || old.test !== test
  })
}

/** `before` is the approved brief that a change starts from. */
export function briefProblems(brief: Brief, before: Brief | null): string[] {
  const large = brief.requirements.filter(({ criteria }) => criteria.length > MOST_CRITERIA)
  return [
    ...large.map(({ id, criteria }) => `${id} has ${criteria.length} criteria. ${MOST_CRITERIA} is the most. Split it into more requirements.`),
    ...(before && openCriteria(before, brief).length === 0 ? ['The change needs at least one new or rewritten criterion that says what is different afterwards.'] : []),
  ]
}

export interface PlanContext {
  needed: { id: string }[]
  /** Modules that exist already and have to stay. */
  modules: string[]
  /** Numbers of earlier tasks. */
  tasks: string[]
  /** Shared components that exist already. */
  components: string[]
}

export function planProblems({ tasks }: Plan, { modules }: Architecture, context: PlanContext): string[] {
  const problems: string[] = []
  const names = modules.map(({ name }) => name)
  const needed = context.needed.map(({ id }) => id)

  for (const name of new Set(names)) if (names.filter((each) => each === name).length > 1) problems.push(`The module ${name} is listed twice.`)
  for (const name of context.modules) if (!names.includes(name)) problems.push(`The module ${name} is missing. Keep every module that exists.`)
  for (const { name, uses } of modules) {
    for (const other of uses) if (!names.includes(other)) problems.push(`The module ${name} uses ${other}, which isn't a module.`)
  }
  const circle = circleIn(modules)
  if (circle) problems.push(`These modules use each other in a circle: ${circle.join(', ')}. Let one of them do without the other.`)

  for (const id of needed) {
    const covering = tasks.filter(({ criteria }) => criteria.includes(id)).map((task) => task.id)
    if (covering.length === 0) problems.push(`${id} is in no task. Every criterion belongs to exactly one.`)
    if (covering.length > 1) problems.push(`${id} is in ${covering.join(' and ')}. Every criterion belongs to exactly one task.`)
  }
  for (const requirement of new Set(needed.map(requirementOf))) {
    const covering = tasks.filter(({ criteria }) => criteria.some((id) => requirementOf(id) === requirement && needed.includes(id))).map(({ id }) => id)
    if (covering.length > 1) problems.push(`${requirement} is split over ${covering.join(' and ')}. Keep the criteria of one requirement in one task.`)
  }

  const next = Math.max(0, ...context.tasks.map((id) => Number(id.slice(1)))) + 1
  for (const { id, module, criteria, files, packages, components } of tasks) {
    if (context.tasks.includes(id)) problems.push(`${id} is taken by an earlier task. Number the new ones from T${next}.`)
    if (!names.includes(module)) problems.push(`${id} belongs to the module ${module}, which isn't in architecture.yaml.`)
    for (const each of criteria) if (!needed.includes(each)) problems.push(`${id} lists ${each}, which isn't open. Open are: ${needed.join(', ')}.`)
    if (criteria.length > MOST_CRITERIA && new Set(criteria.map(requirementOf)).size > 1) problems.push(`${id} has ${criteria.length} criteria. Split it so that each task has at most ${MOST_CRITERIA}.`)
    if (files.length > MOST_FILES) problems.push(`${id} changes ${files.length} files outside its module. Split it so that each task has at most ${MOST_FILES}.`)
    for (const file of files) if (file.split('/').some((part) => part === '..' || part === '.' || part === '')) problems.push(`${id} lists ${file}. Write the path without dots or empty parts.`)
    for (const name of packages) if (!PACKAGE.test(name)) problems.push(`${id} lists the package ${name}. Only names from the npm registry work, such as zod or zod@4.6.7.`)
    for (const name of components) if (context.components.includes(name)) problems.push(`${id} wants to add the shared component ${name}, which exists. Use it instead.`)
  }
  return problems
}

const PACKAGE = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(@\d[\w.+-]*)?$/

/**
 * Finished criteria of requirements whose description changed. Nothing has to be built for them, but
 * they were proven under other words, so they are tested again.
 */
export function describedAgain(before: Brief | null, brief: Brief): string[] {
  const open = new Set(openCriteria(before, brief).map(({ id }) => id))
  return brief.requirements
    .filter(({ id, text }) => before?.requirements.some((old) => old.id === id && old.text !== text))
    .flatMap(({ criteria }) => criteria.map(({ id }) => id)).filter((id) => !open.has(id))
}

/** The requirements that hold these criteria, without the others. */
export function requirementsWith(brief: Brief, criteria: string[]): Requirement[] {
  return brief.requirements.flatMap((requirement) => {
    const own = requirement.criteria.filter(({ id }) => criteria.includes(id))
    return own.length > 0 ? [{ ...requirement, criteria: own }] : []
  })
}

/** The texts of these criteria and of their requirements, by id. */
export function wordsOf(brief: Brief, criteria: string[]): Record<string, string> {
  return Object.fromEntries(requirementsWith(brief, criteria).flatMap((each) => [each, ...each.criteria]).map(({ id, text }) => [id, text]))
}

/** Whether a browser can test anything about a task. The rest is for a person to judge. */
export function needsTests(brief: Brief, { criteria }: Task): boolean {
  return brief.requirements.flatMap((each) => each.criteria).some(({ id, test }) => test === 'browser' && criteria.includes(id))
}

/** `R2` for `R2.1`. */
export function requirementOf(criterion: string): string {
  return criterion.split('.')[0]!
}

function circleIn(modules: Architecture['modules']): string[] | null {
  const uses = new Map(modules.map(({ name, uses }) => [name, uses]))
  const clear = new Set<string>()
  const follow = (name: string, path: string[]): string[] | null => {
    if (path.includes(name)) return path.slice(path.indexOf(name))
    if (clear.has(name)) return null
    for (const other of uses.get(name) ?? []) {
      const circle = follow(other, [...path, name])
      if (circle) return circle
    }
    clear.add(name)
    return null
  }
  for (const { name } of modules) {
    const circle = follow(name, [])
    if (circle) return circle
  }
  return null
}
