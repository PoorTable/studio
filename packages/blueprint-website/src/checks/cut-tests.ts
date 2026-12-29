import { stripTypeScriptTypes } from 'node:module'

const TEST = /^\s*test\((['"`])(R\d+\.\d+)[:\s]/

/**
 * See `Checks` in `packages/project`. Reads the text only, and runs nothing of it. Nobody may change the tests of a
 * finished part, so whatever the checks would refuse afterwards, such as a helper without a use, means that it can't be cut.
 */
export function withoutTests(text: string, criteria: string[]): string | null {
  const lines = text.split('\n')
  const kept: string[] = []
  for (let at = 0; at < lines.length; at++) {
    if (!criteria.includes(TEST.exec(lines[at]!)?.[2] ?? '')) {
      kept.push(lines[at]!)
      continue
    }
    const end = lastLine(lines, at)
    if (end === null) return null
    while (/^\s*\/\//.test(kept.at(-1) ?? '')) kept.pop() // What was said about it.
    at = end
    if (lines[at + 1]?.trim() === '' && (kept.at(-1)?.trim() === '' || /\{\s*$/.test(kept.at(-1) ?? ''))) at++
  }
  if (kept.length === lines.length) return names(text, criteria) ? null : text
  while (kept.length > 1 && kept.at(-1) === '' && kept.at(-2)?.trim() === '') kept.pop()
  const cut = withoutUnusedImports(kept.join('\n'), text)
  return isWhole(cut) && /^\s*test\(/m.test(cut) && !names(cut, criteria) && declared(cut).every((name) => uses(cut, name) > 1 || uses(text, name) < 2) ? cut : null
}

/** The first line where the statement that starts at `first` is complete, however its braces and quotes look. */
function lastLine(lines: string[], first: number): number | null {
  for (let last = first; last < lines.length; last++) {
    if (/\)\s*;?\s*$/.test(lines[last]!) && isWhole(lines.slice(first, last + 1).join('\n'))) return last
  }
  return null
}

function isWhole(text: string): boolean {
  const { emitWarning } = process
  process.emitWarning = () => {} // Node prints a note about this function on the user's terminal.
  try {
    stripTypeScriptTypes(text)
    return true
  } catch {
    return false
  } finally {
    process.emitWarning = emitWarning
  }
}

/** Whether a test for one of these is still there, in a form that wasn't recognized. */
function names(text: string, criteria: string[]): boolean {
  return [...text.matchAll(/['"`](R\d+\.\d+)[:\s]/g)].some(([, id]) => criteria.includes(id!))
}

function withoutUnusedImports(text: string, before: string): string {
  return text.replace(/^import \{([^}]*)\} from/m, (whole, list: string) => {
    const all = list.split(',').map((each) => each.trim()).filter(Boolean)
    const used = all.filter((name) => uses(text, name) > 1 || uses(before, name) < 2)
    return used.length === all.length || used.length === 0 ? whole : `import { ${used.join(', ')} } from`
  })
}

/** Every name that the file gives to something. */
function declared(text: string): string[] {
  const single = [...text.matchAll(/\b(?:const|let|var|function|class|interface|type)\s+(\w+)/g)].map(([, name]) => name!)
  const several = [...text.matchAll(/(?:\b(?:const|let|var)|\bimport(?:\s+type)?)\s*[{[]([^=]*?)[}\]]\s*(?:=|from)/g)].flatMap(([, list]) => list!.match(/\w+/g) ?? [])
  return [...single, ...several]
}

const uses = (text: string, name: string) => text.match(new RegExp(`(?<![\\w$])${name.replace(/\W/g, '\\$&')}(?![\\w$])`, 'g'))?.length ?? 0
