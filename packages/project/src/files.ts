import { readFile, stat, writeFile } from 'node:fs/promises'
import { isScalar, LineCounter, parseDocument, stringify, visit, type Document } from 'yaml'
import { type z } from 'zod'

/** A file that doesn't have the agreed form. `problems` go back to the agent word for word. */
export class FormatError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    const first = problems.slice(0, MOST_PROBLEMS).map(plain)
    if (problems.length > first.length) first.push(`And ${problems.length - first.length} more.`)
    super(first.join('\n'))
    this.name = 'FormatError'
    this.problems = first
  }
}

const MOST_PROBLEMS = 20
const MOST_BYTES = 1024 * 1024

/** Problems quote the file, which must not be able to control the user's terminal. */
const plain = (text: string) => text.replaceAll(/[^\P{Cc}\n]/gu, '�')

/** Reads YAML text, which includes JSON, and checks its form. */
export function parseAs<T extends z.ZodType>(schema: T, text: string): z.infer<T> {
  const value = valueOf(text)
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new FormatError(result.error.issues.map(({ path, message }) => (path.length > 0 ? `${path.join('.')}: ${message}` : message)))
}

/** The usual cause, which the package's own message doesn't say. */
const NEEDS_QUOTES = 'A text with a colon in it needs double quotes around all of it, and \\" for each double quote inside. '

function valueOf(text: string): unknown {
  if (Buffer.byteLength(text) > MOST_BYTES) throw new FormatError(['This is larger than 1 MB.'])
  // The package compares every key with every other one, which takes seconds for large files.
  const lines = new LineCounter()
  const document = parseDocument(text, { uniqueKeys: false, logLevel: 'error', lineCounter: lines })
  const problems = [...document.errors, ...document.warnings].map(({ code, message }) => `This isn't valid YAML: ${code === 'BLOCK_AS_IMPLICIT_KEY' ? NEEDS_QUOTES : ''}${message}`)
  // Older versions turn some values into dates and other things that aren't plain data.
  if (document.directives?.yaml.version !== '1.2') problems.push('Only YAML 1.2 can be read.')
  if (problems.length === 0) problems.push(...refused(document, lines))
  if (problems.length > 0) throw new FormatError(problems)
  try {
    return document.toJS({ maxAliasCount: 0 })
  } catch (error) {
    throw new FormatError([`This isn't valid YAML: ${(error as Error).message}`])
  }
}

/** Tags turn values into something else than plain data, and a repeated key would quietly win over the first. */
function refused(document: Document, lines: LineCounter): string[] {
  const problems: string[] = []
  const lineOf = (node: unknown) => lines.linePos((node as { range?: number[] | null } | null)?.range?.[0] ?? 0).line
  visit(document, {
    Node(_, node) {
      if ('tag' in node && node.tag) problems.push(`Line ${lineOf(node)} has a tag, which isn't allowed: ${node.tag}`)
    },
  })
  visit(document, {
    Map(_, { items }) {
      const seen = new Set<string>()
      for (const { key } of items) {
        const name = String(isScalar(key) ? key.value : key)
        if (seen.has(name)) problems.push(`"${name}" is used twice in line ${lineOf(key)}.`)
        seen.add(name)
      }
    },
  })
  return problems
}

export async function readAs<T extends z.ZodType>(schema: T, file: string): Promise<z.infer<T>> {
  if ((await stat(file)).size > MOST_BYTES) throw new FormatError(['This is larger than 1 MB.'])
  return parseAs(schema, await readFile(file, 'utf8'))
}

export async function writeYaml(file: string, value: unknown): Promise<void> {
  await writeFile(file, toYaml(value))
}

/** Repeated values are written in full, because `parseAs` refuses references. */
export function toYaml(value: unknown): string {
  return stringify(value, { lineWidth: 100, aliasDuplicateObjects: false })
}

/** With every text in quotes and on one line, so whoever copies the style can write any text. */
export function toQuotedYaml(value: unknown): string {
  return stringify(value, { lineWidth: 0, aliasDuplicateObjects: false, defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' })
}
