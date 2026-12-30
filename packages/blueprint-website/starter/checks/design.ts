import { existsSync, readFileSync } from 'node:fs'
import ts from 'typescript'
import { parse as parseYaml } from 'yaml'
import { CSS, toCss, TOKENS } from '../scripts/tokens.js'
import { filesIn, ownNames, report, type Problem } from './files.ts'
import { lineOf, parse } from './imports.ts'
import { scriptProblems } from './scripts.ts'
import { SHARED_COMPONENTS } from './shared-components.ts'
import { styleSheetProblems } from './style-sheets.ts'

const PLAN = 'studio/plan.yaml'
/** Written by Studio or by `npm run tokens`. */
const MADE = /^src\/ui\/(?:tokens\.css|fonts\.css|fonts\/)/

/** Next.js takes them, and the checks can't look inside. */
const UNREADABLE = /\.(?:[cm]?[jt]sx?|mdx|s[ac]ss|less)$/i

const files = filesIn('src').filter((file) => !MADE.test(file))
const own = ownNames()
report('design', [
  ...tokenProblems(),
  ...files.filter((file) => file.endsWith('.css')).flatMap((file) => styleSheetProblems(file, own)),
  ...files.filter((file) => /\.tsx?$/.test(file)).flatMap((file) => scriptProblems(file, own)),
  ...files.filter((file) => UNREADABLE.test(file) && !/\.tsx?$/.test(file)).map((file) => ({ file, line: 1, text: 'The checks can\'t read this kind of file. Scripts end in .ts or .tsx, and styles in .module.css.' })),
  ...newComponentProblems(),
])

function tokenProblems(): Problem[] {
  return readFileSync(CSS, 'utf8') === toCss(JSON.parse(readFileSync(TOKENS, 'utf8'))) ? []
    : [{ file: CSS, line: 1, text: `Doesn't match ${TOKENS}. Undo changes in this file and run \`npm run tokens\`.` }]
}

function newComponentProblems(): Problem[] {
  const planned = existsSync(PLAN) ? ((parseYaml(readFileSync(PLAN, 'utf8')) as { tasks?: { components?: string[] }[] } | null)?.tasks ?? []).flatMap(({ components = [] }) => components) : []
  const allowed = new Set([...SHARED_COMPONENTS, ...planned])
  const index = parse('src/ui/index.ts')
  return index.statements.flatMap((statement) => {
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly || !statement.exportClause || !ts.isNamedExports(statement.exportClause)) return []
    return statement.exportClause.elements
      .filter((each) => !each.isTypeOnly && !allowed.has(each.name.text))
      .map((each) => ({ file: 'src/ui/index.ts', line: lineOf(each), text: `${each.name.text} is a new shared component that ${PLAN} doesn't list. Use one that exists, or build it inside your feature. A planned one is listed under \`components\` of its task.` }))
  })
}
