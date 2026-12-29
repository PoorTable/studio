import { isDeepStrictEqual } from 'node:util'

type Json = Record<string, unknown>
interface Locked extends Json { version?: string; resolved?: string; integrity?: string }

const LISTS = ['dependencies', 'devDependencies'] as const
const REGISTRY = 'https://registry.npmjs.org/'

/** What is wrong with changes to `package.json` and `package-lock.json`, given as texts in this order. */
export function packageProblems(before: string[], after: string[], planned: string[]): string[] {
  const [oldManifest, oldLock, manifest, lock] = [...before, ...after].map(parse)
  if (!manifest || !lock) return [`${manifest ? 'package-lock.json' : 'package.json'}: This isn't valid JSON. Undo your changes and run npm install --save-exact again.`]
  const names = planned.map((each) => /^(?:@[\w.-]+\/)?[\w.-]+/.exec(each)?.[0] ?? each)
  return [...manifestProblems(oldManifest ?? {}, manifest, names), ...lockProblems(oldLock ?? {}, lock, manifest)]
}

function manifestProblems(before: Json, after: Json, planned: string[]): string[] {
  const problems: string[] = []
  const rest = (manifest: Json) => Object.fromEntries(Object.entries(manifest).filter(([name]) => !(LISTS as readonly string[]).includes(name)))
  if (!isDeepStrictEqual(rest(before), rest(after))) problems.push('package.json: Only "dependencies" and "devDependencies" may grow. Undo the other changes.')
  for (const list of LISTS) {
    const [old, now] = [objectIn(before, list), objectIn(after, list)]
    for (const [name, version] of Object.entries(old)) if (now[name] !== version) problems.push(`package.json: ${name} has to stay in ${list} at ${String(version)}.`)
    for (const [name, version] of Object.entries(now)) {
      if (Object.hasOwn(old, name)) continue
      if (!planned.includes(name)) problems.push(`package.json: ${name} is new, and the plan lists ${planned.join(', ')} for this task. Remove it with npm uninstall ${name}.`)
      else if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(version)) problems.push(`package.json: ${name} needs an exact version. Run npm install --save-exact ${name}.`)
    }
  }
  return problems
}

/** Packages that were there stay the same, and new ones come from the registry under their own name. */
function lockProblems(before: Json, after: Json, manifest: Json): string[] {
  const [old, now] = [objectIn(before, 'packages'), objectIn(after, 'packages')] as Record<string, Locked>[]
  const problem = (text: string) => `package-lock.json: ${text} Undo your changes to this file and run npm install --save-exact again.`
  const problems: string[] = []
  if (LISTS.some((list) => !isDeepStrictEqual(objectIn(now![''] ?? {}, list), objectIn(manifest, list)))) problems.push(problem("It doesn't fit package.json."))
  for (const [path, { version, resolved, integrity }] of Object.entries(old!)) {
    const same = now![path]
    if (path !== '' && !isDeepStrictEqual({ version, resolved, integrity }, { version: same?.version, resolved: same?.resolved, integrity: same?.integrity })) problems.push(problem(`${path} was there before and has changed.`))
  }
  for (const [path, entry] of Object.entries(now!)) {
    if (path === '' || Object.hasOwn(old!, path)) continue
    const at = path.lastIndexOf('node_modules/')
    const name = path.slice(at + 'node_modules/'.length)
    const parent = path.slice(0, Math.max(0, at - 1))
    if (parent !== '' && Object.hasOwn(old!, parent)) problems.push(problem(`${path} is inside a package that was there before.`))
    else if (at === -1 || entry.link || entry.resolved !== `${REGISTRY}${name}/-/${name.split('/').at(-1)}-${entry.version}.tgz` || !/^sha512-/.test(entry.integrity ?? '')) {
      problems.push(problem(`${path} doesn't come from registry.npmjs.org under its own name.`))
    }
  }
  return problems
}

function parse(text: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : undefined
  } catch {
    return undefined
  }
}

function objectIn(value: Json, name: string): Json {
  const found = value[name]
  return typeof found === 'object' && found !== null ? found as Json : {}
}
