import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Problem {
  file: string
  line: number
  /** What is wrong, and what to do instead. */
  text: string
}

/** Every file below a folder, such as `src/ui/button.tsx`, in a fixed order. */
export function filesIn(folder: string): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted()
}

/** Names of styles, such as `--share`, that a script or a style sheet of the site sets itself. */
export function ownNames(): Set<string> {
  return new Set(filesIn('src').flatMap((file) => {
    const pattern = file.endsWith('.css') ? /(--[\w-]+)\s*:/g : /\.tsx?$/.test(file) ? /['"`](--[\w-]+)['"`]/g : undefined
    return pattern ? [...readFileSync(file, 'utf8').matchAll(pattern)].map(([, name]) => name!) : []
  }))
}

/** Prints one line for each problem. The check has failed when there is one. */
export function report(check: string, problems: Problem[]): void {
  for (const { file, line, text } of problems) console.log(`${file}:${line} ${text.replace(/\s+/g, ' ').trim()}`)
  if (problems.length === 0) console.log(`${check}: no problems`)
  else process.exitCode = 1
}
