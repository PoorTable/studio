import type ts from 'typescript'

export type OwnFunction = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration | ts.MethodDeclaration

/** What an expression in a test can be, as far as reading it tells. A promise counts as what it brings. */
export type Value =
  /** Not known yet. What still is at the end stands in code that never runs. */
  | { is: 'unknown' }
  /** Null or undefined. */
  | { is: 'nothing' }
  /** Text, numbers, lists and so on. Nothing in it leads to the page or to a function. `own` are fields that it is known to have. */
  | { is: 'data'; from: number; own?: Set<string> }
  /** The page and everything that comes from it. The clock or chance may have picked it. */
  | { is: 'site'; isPicked: boolean }
  /** Something that can only be handed on, such as `expect.any(Number)`. */
  | { is: 'sealed' }
  /** `shows` when it is about something that the page shows. */
  | { is: 'expectation'; negated: boolean; shows: boolean }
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
/** Where data is from. The rest is written in the test. */
export const PAGE = 1
/** The clock or chance, which can be another one the next time. */
export const CLOCK = 2
/** One of several things that the clock or chance chose, so a test can look for this today and for that tomorrow. */
export const PICKED = 4

export const data = (from: number, own?: Set<string>): Value => (own ? { is: 'data', from, own } : { is: 'data', from })
export const DATA = data(0)
export const SITE: Value = { is: 'site', isPicked: false }
export const PICKED_SITE: Value = { is: 'site', isPicked: true }
export const SEALED: Value = { is: 'sealed' }
export const MIXED: Value = { is: 'mixed' }

const DEEPEST = 5

export const isPlain = (value: Value) => value.is === 'data' || value.is === 'nothing' || value.is === 'unknown'
const isUnknown = (value: Value) => value.is === 'unknown'

export function listOf(items: Value[]): Value {
  return items.some(isUnknown) ? UNKNOWN : items.every(isPlain) ? data(fromOf(...items)) : shallow({ is: 'list', items, each: join(items) })
}

export function anyNumberOf(each: Value): Value {
  return isUnknown(each) ? each : isPlain(each) ? data(fromOf(each)) : shallow({ is: 'list', items: undefined, each })
}

export function objectOf(fields: Map<string, Value>): Value {
  return [...fields.values()].some(isUnknown) ? UNKNOWN : [...fields.values()].every(isPlain) ? data(fromOf(...fields.values()), new Set(fields.keys())) : shallow({ is: 'object', fields })
}

/** Where everything in these is from, all together. */
export const fromOf = (...values: Value[]): number => values.reduce((all, value) => all | fromOne(value), 0)

function fromOne(value: Value): number {
  switch (value.is) {
    case 'data': return value.from
    case 'site': return PAGE | (value.isPicked ? PICKED : 0)
    case 'list': return fromOf(value.each, ...value.items ?? [])
    case 'object': return fromOf(...value.fields.values())
    default: return 0
  }
}

/** What becomes of a value where a condition decided about it. */
export function decidedBy(value: Value, from: number): Value {
  const isPicked = (from & (CLOCK | PICKED)) !== 0
  if (value.is === 'data') return data(value.from | (from & PAGE) | (isPicked ? CLOCK | PICKED : 0), value.own)
  if (value.is === 'list') return { ...value, items: value.items?.map((each) => decidedBy(each, from)), each: decidedBy(value.each, from) }
  if (value.is === 'object') return { ...value, fields: new Map([...value.fields].map(([name, each]) => [name, decidedBy(each, from)])) }
  return value.is === 'site' && isPicked ? PICKED_SITE : value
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
  if (a.is === 'expectation' && b.is === 'expectation') return { is: 'expectation', negated: a.negated || b.negated, shows: a.shows && b.shows }
  if (a.is === 'data' && b.is === 'data') return data(a.from | b.from, a.own && b.own?.intersection(a.own))
  if (a.is === 'site' && b.is === 'site') return a.isPicked ? a : b
  if (a.is === 'builtin' && b.is === 'builtin') return a.name === b.name ? a : MIXED
  if (a.is === b.is) return a
  // What an action or an expectation leaves behind. Nobody can do anything with it.
  return [a.is, b.is].every((each) => each === 'site' || each === 'sealed') ? (fromOf(a, b) & PICKED ? PICKED_SITE : SITE) : MIXED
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
  if (a.is === 'expectation' && b.is === 'expectation') return a.negated === b.negated && a.shows === b.shows
  if (a.is === 'data' && b.is === 'data') return a.from === b.from && a.own?.size === b.own?.size && (!a.own || a.own.isSubsetOf(b.own!))
  if (a.is === 'site' && b.is === 'site') return a.isPicked === b.isPicked
  return a.is === b.is && !['list', 'object', 'function', 'builtin', 'expectation'].includes(a.is)
}
