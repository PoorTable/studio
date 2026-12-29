import { readFile, writeFile } from 'node:fs/promises'
import { parse, stringify } from 'yaml'
import { type z } from 'zod'

/** A file that doesn't have the agreed form. `problems` go back to the agent word for word. */
export class FormatError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(problems.join('\n'))
    this.name = 'FormatError'
    this.problems = problems
  }
}

/** Reads YAML text, which includes JSON, and checks its form. */
export function parseAs<T extends z.ZodType>(schema: T, text: string): z.infer<T> {
  let value: unknown
  try {
    value = parse(text, { maxAliasCount: 0 })
  } catch (error) {
    throw new FormatError([`This isn't valid YAML: ${(error as Error).message}`])
  }
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new FormatError(result.error.issues.map(({ path, message }) => (path.length > 0 ? `${path.join('.')}: ${message}` : message)))
}

export async function readAs<T extends z.ZodType>(schema: T, file: string): Promise<z.infer<T>> {
  return parseAs(schema, await readFile(file, 'utf8'))
}

export async function writeYaml(file: string, value: unknown): Promise<void> {
  await writeFile(file, toYaml(value))
}

/** Repeated values are written in full, because `parseAs` refuses references. */
export function toYaml(value: unknown): string {
  return stringify(value, { lineWidth: 100, aliasDuplicateObjects: false })
}
