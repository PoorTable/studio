// Before a feature is built, its tests have to look for something that isn't there yet. They stop at the
// first thing that is missing, so a trial run goes on after every failure and notes what is true already.
import type { Tried } from './results.ts'

const noted: Tried[] = []

/** What was tried since the last time. */
export const takeNotes = (): Tried[] => noted.splice(0)

const originals = new WeakMap<object, object>()
const isObject = (value: unknown): value is object => (typeof value === 'object' && value !== null) || typeof value === 'function'
/** Playwright's own objects have classes, unlike what they read from a page. */
const isPlaywrights = (value: object) => ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(value)) && !(value instanceof Date || value instanceof URL || value instanceof Error || value instanceof RegExp || Buffer.isBuffer(value))

function original(value: unknown): unknown {
  if (!isObject(value)) return value
  if (originals.has(value)) return originals.get(value)
  if (typeof value === 'function') return (...given: unknown[]) => original(value(...given.map(patient)))
  if (Array.isArray(value)) return value.map(original)
  return Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([name, each]) => [name, original(each)])) : value
}

/** A page, or something from it, on which nothing fails. The reader of the tests makes sure that they only call its methods. */
export function patient<T>(value: T): T {
  if (Array.isArray(value)) return value.map(patient) as T
  if (!isObject(value) || !isPlaywrights(value)) return value
  const proxy = new Proxy(value, {
    get(target, name) {
      const part: unknown = Reflect.get(target, name, target)
      if (typeof part !== 'function') return patient(part)
      return (...given: unknown[]) => settle(() => part.apply(target, given.map(original)), patient, () => undefined)
    },
  })
  originals.set(proxy, value)
  return proxy
}

/** Like `expect`, but only notes what comes out. */
export function noting<Expect extends object>(expect: Expect): Expect {
  return new Proxy(expect, {
    apply: (target, _, given: unknown[]) => matchers((target as unknown as (...all: unknown[]) => object)(...given.map(original))),
    get(target, name) {
      const part: unknown = Reflect.get(target, name)
      return (name === 'soft' || name === 'poll') && typeof part === 'function' ? (...given: unknown[]) => matchers(part.apply(target, given.map(original))) : part
    },
  })
}

function matchers(of: object): object {
  return new Proxy(of, {
    get(target, name) {
      const part: unknown = Reflect.get(target, name)
      if (typeof part !== 'function') return isObject(part) ? matchers(part) : part
      return (...given: unknown[]) => {
        const line = lineInTest()
        const note = (passed: boolean) => { if (line !== undefined) noted.push({ line, passed }) }
        return settle(() => part.apply(target, given.map(original)), () => note(true), () => note(false))
      }
    },
  })
}

function settle(work: () => unknown, onSuccess: (result: unknown) => unknown, onFailure: () => unknown): unknown {
  try {
    const result = work()
    return result instanceof Promise ? result.then(onSuccess, onFailure) : onSuccess(result)
  } catch {
    return onFailure()
  }
}

function lineInTest(): number | undefined {
  const [, line] = /[\\/]tests[\\/]acceptance[\\/][^\n]*?\.spec\.ts:(\d+)/.exec(new Error().stack ?? '') ?? []
  return line === undefined ? undefined : Number(line)
}
