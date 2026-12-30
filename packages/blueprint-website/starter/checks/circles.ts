import type { Problem } from './files.ts'
import { readSources } from './imports.ts'

/** Files that import each other in a circle. */
export function circles(): Problem[] {
  const sources = readSources()
  const done = new Set<string>()
  const problems: Problem[] = []
  const walk = (file: string, path: string[]) => {
    if (done.has(file)) return
    for (const { file: next, line, onlyTypes } of sources.get(file)?.imports ?? []) {
      if (!next || onlyTypes) continue
      const start = [...path, file].indexOf(next)
      if (start === -1) walk(next, [...path, file])
      else problems.push({ file, line, text: `Imports in a circle: ${[...[...path, file].slice(start), next].join(' → ')}. Move what they share into a file of its own that imports none of them.` })
    }
    done.add(file)
  }
  for (const file of sources.keys()) walk(file, [])
  return problems
}
