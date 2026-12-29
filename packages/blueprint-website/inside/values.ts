import type ts from 'typescript'

export type OwnFunction = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration | ts.MethodDeclaration

/** What an expression in a test can be, as far as reading it tells. A promise counts as what it brings. */
export type Value =
  /** Not known yet. What still is at the end stands in code that never runs. */
  | { is: 'unknown' }
  /** Null or undefined. */
  | { is: 'nothing' }
  /** The test's own text, numbers, lists and so on. Nothing in it leads to the page or to a function. */
  | { is: 'data' }
  /** The page and everything that comes from it. */
  | { is: 'site' }
  /** Something that can only be handed on, such as `expect.any(Number)`. */
  | { is: 'sealed' }
  | { is: 'expectation'; negated: boolean }
  /** `JSON`, `expect` and the like. */
  | { is: 'builtin'; name: string }
  /** `items` when their number is known. `each` is what any of them can be. */
  | { is: 'list'; items: Value[] | undefined; each: Value }
  | { is: 'object'; fields: Map<string, Value> }
  | { is: 'function'; nodes: Set<OwnFunction> }
  /** One thing in one case and something else in another. */
  | { is: 'mixed' }

export const UNKNOWN: Value = { is: 'unknown' }
export const NOTHING: Value = { is: 'nothing' }
export const DATA: Value = { is: 'data' }
export const SITE: Value = { is: 'site' }
export const SEALED: Value = { is: 'sealed' }
export const MIXED: Value = { is: 'mixed' }

const DEEPEST = 5

export const isPlain = (value: Value) => value.is === 'data' || value.is === 'nothing' || value.is === 'unknown'
const isUnknown = (value: Value) => value.is === 'unknown'

export function listOf(items: Value[]): Value {
  return items.some(isUnknown) ? UNKNOWN : items.every(isPlain) ? DATA : shallow({ is: 'list', items, each: join(items) })
}

export function anyNumberOf(each: Value): Value {
  return isUnknown(each) ? each : isPlain(each) ? DATA : shallow({ is: 'list', items: undefined, each })
}

export function objectOf(fields: Map<string, Value>): Value {
  return [...fields.values()].some(isUnknown) ? UNKNOWN : [...fields.values()].every(isPlain) ? DATA : shallow({ is: 'object', fields })
}

/** What something is that can be any of these. */
export function join(values: Value[]): Value {
  return values.reduce(joinTwo, UNKNOWN)
}

function joinTwo(a: Value, b: Value): Value {
  if (a === b || isUnknown(b)) return a
  if (isUnknown(a) || a.is === 'nothing') return b
  if (b.is === 'nothing') return a
  if (a.is === 'list' && b.is === 'list') {
    const items = a.items && a.items.length === b.items?.length ? a.items.map((each, index) => joinTwo(each, b.items![index]!)) : undefined
    return shallow({ is: 'list', items, each: joinTwo(a.each, b.each) })
  }
  if (a.is === 'object' && b.is === 'object') {
    return shallow({ is: 'object', fields: new Map([...a.fields.keys(), ...b.fields.keys()].map((name) => [name, joinTwo(a.fields.get(name) ?? NOTHING, b.fields.get(name) ?? NOTHING)])) })
  }
  if (a.is === 'function' && b.is === 'function') return { is: 'function', nodes: a.nodes.union(b.nodes) }
  if (a.is === 'expectation' && b.is === 'expectation') return { is: 'expectation', negated: a.negated || b.negated }
  if (a.is === 'builtin' && b.is === 'builtin') return a.name === b.name ? a : MIXED
  if (a.is === b.is) return a
  // What an action or an expectation leaves behind. Nobody can do anything with it.
  return [a.is, b.is].every((each) => each === 'site' || each === 'sealed') ? SITE : MIXED
}

/** A list that holds itself would never end. */
const shallow = (value: Value): Value => (depth(value) > DEEPEST ? MIXED : value)

function depth(value: Value): number {
  const inner = value.is === 'list' ? [value.each, ...value.items ?? []] : value.is === 'object' ? [...value.fields.values()] : []
  return inner.length === 0 ? 0 : 1 + Math.max(...inner.map(depth))
}

/** Whether two values are the same, for knowing when there's nothing more to learn. */
export function same(a: Value, b: Value): boolean {
  if (a === b) return true
  if (a.is === 'list' && b.is === 'list') return same(a.each, b.each) && a.items?.length === b.items?.length && (a.items ?? []).every((each, index) => same(each, b.items![index]!))
  if (a.is === 'object' && b.is === 'object') return a.fields.size === b.fields.size && [...a.fields].every(([name, each]) => b.fields.has(name) && same(each, b.fields.get(name)!))
  if (a.is === 'function' && b.is === 'function') return a.nodes.size === b.nodes.size && a.nodes.isSubsetOf(b.nodes)
  if (a.is === 'builtin' && b.is === 'builtin') return a.name === b.name
  if (a.is === 'expectation' && b.is === 'expectation') return a.negated === b.negated
  return a.is === b.is && !['list', 'object', 'function', 'builtin', 'expectation'].includes(a.is)
}
