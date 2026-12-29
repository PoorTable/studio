import { readFileSync } from 'node:fs'
import postcss from 'postcss'
import type { Problem } from './files.ts'
import { nameProblem, tokens, valueProblem } from './values.ts'

const QUERIES = /^(?:\((?:min-width: 48rem|width >= 48rem|hover: hover|prefers-[a-z-]+: [a-z-]+)\)|print)$/

/** Colors, fonts and sizes in a CSS file that don't come from the tokens. */
export function styleSheetProblems(file: string): Problem[] {
  const problems: Problem[] = []
  const add = (node: postcss.Node, text: string | undefined) => {
    if (text) problems.push({ file, line: node.source?.start?.line ?? 1, text })
  }
  let sheet: postcss.Root
  try {
    sheet = postcss.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    const { line = 1, reason } = error as postcss.CssSyntaxError
    return [{ file, line, text: `This isn't valid CSS: ${reason}.` }]
  }
  if (!file.startsWith('src/ui/') && !file.endsWith('.module.css')) add(sheet, 'Styles here would apply to the whole site. Rename the file to end in .module.css and use its classes as className={styles.name}.')
  const own = new Set<string>()
  sheet.walkDecls(/^--/, ({ prop }) => { own.add(prop) })
  sheet.walkDecls((declaration) => {
    const { prop, value } = declaration
    if (tokens.has(prop)) add(declaration, `${prop} is a token and can't be changed here. Use it as it is, or take another one.`)
    add(declaration, valueProblem(prop, value) ?? nameProblem(value, own))
    if (/url\(\s*["']?(?:https?:)?\/\//.test(value)) add(declaration, 'Loads a file from another server. Put it into public/<feature>/ and use its path, such as url(/shop/photo.jpg).')
  })
  sheet.walkAtRules((rule) => {
    if (rule.name === 'media' && !QUERIES.test(rule.params)) add(rule, `The layout changes at one width only. Use @media (min-width: 48rem) for wide screens instead of ${rule.params}, and write the styles for phones without a query.`)
    if (rule.name === 'font-face' || (rule.name === 'import' && !file.startsWith('src/ui/'))) add(rule, `@${rule.name} doesn't belong here. The site has two fonts, var(--font-heading) and var(--font-body).`)
  })
  return problems
}
