import ts from 'typescript'
import type { Problem } from './files.ts'
import { lineOf, parse } from './imports.ts'
import { INSTEAD_OF, SHARED_COMPONENTS } from './shared-components.ts'
import { foreignColor, nameProblem, valueProblem } from './values.ts'

const COLOR_ATTRIBUTES = new Set(['fill', 'stroke', 'color', 'bgcolor', 'stopColor', 'floodColor', 'lightingColor'])
const INSTEAD_OF_ROLE: Record<string, string> = { button: 'Button', link: 'Link', checkbox: 'Checkbox', dialog: 'Dialog', tab: 'Tabs', table: 'Table' }
const LOADS = new Set(['src', 'srcSet', 'poster'])

/** Rebuilt shared components in a script, and colors, fonts and sizes that don't come from the tokens. */
export function scriptProblems(file: string, own: Set<string>): Problem[] {
  const isShared = file.startsWith('src/ui/')
  const problems: Problem[] = []
  const add = (node: ts.Node, text: string | undefined) => {
    if (text) problems.push({ file, line: lineOf(node), text })
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningLikeElement(node)) add(node, isShared ? undefined : elementProblem(node))
    if (ts.isJsxAttribute(node)) attributeProblems(node, isShared, own).forEach((text) => add(node, text))
    if (!isShared && ts.isImportDeclaration(node)) add(node, importProblem((node.moduleSpecifier as ts.StringLiteral).text))
    if (!isShared && (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node) || ts.isClassDeclaration(node))) {
      const name = node.name && ts.isIdentifier(node.name) ? node.name.text : ''
      if (SHARED_COMPONENTS.includes(name)) add(node, `src/ui already has a component called ${name}. Use that one: import { ${name} } from '@/ui'. If this is something else, give it another name.`)
    }
    // `const colors = ['#ff0000']`. Attributes are looked at above.
    if (ts.isStringLiteralLike(node) && !ts.isJsxAttribute(node.parent) && isColor(node) && !isInStyle(node)) {
      add(node, `Uses the color ${node.text}. Use a token, such as 'var(--color-primary)'.`)
    }
    ts.forEachChild(node, visit)
  }
  visit(parse(file))
  return problems
}

const COLOR = /^(?:rgb|hsl|oklch|oklab|lab|lch)a?\(|^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
/** A word such as #add, or a number such as #123. The same sign again and again is a color, as in #fff. */
const PERHAPS_COLOR = /^#(?!([0-9a-f])\1+$)(?:[a-f]+|\d{3,4})$/i
const ABOUT_COLOR = /colou?r|palette|shade|tint|swatch|fill|stroke|background/i
/** Where a text with # is a place on a page. */
const ABOUT_PLACE = /href|url|link|path|route|anchor|hash|target|section|selector|^(?:to|id|push|replace|closest|matches|startsWith|endsWith)$/i

function isColor(node: ts.StringLiteralLike): boolean {
  if (!COLOR.test(node.text)) return false
  const names = namesAround(node)
  if (names.some((name) => ABOUT_COLOR.test(name))) return true
  return !PERHAPS_COLOR.test(node.text) && !(node.text.startsWith('#') && ABOUT_PLACE.test(names[0] ?? ''))
}

/** What a value is for, from the inside out: the attribute, the property, the function and the variable that get it. */
function namesAround(node: ts.Node): string[] {
  const names: string[] = []
  for (let each = node; each.parent && !ts.isStatement(each) && !ts.isFunctionLike(each); each = each.parent) {
    const { parent } = each
    if (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent) || ts.isParameter(parent)) names.push(parent.name.getText())
    else if (ts.isCallExpression(parent)) names.push(ts.isPropertyAccessExpression(parent.expression) ? parent.expression.name.text : parent.expression.getText())
    else if (ts.isBinaryExpression(parent)) names.push((parent.left === each ? parent.right : parent.left).getText())
  }
  return names
}

function elementProblem(node: ts.JsxOpeningLikeElement): string | undefined {
  const tag = node.tagName.getText()
  const attributes = new Map(node.attributes.properties.filter(ts.isJsxAttribute).map((each) => [each.name.getText(), each]))
  if (tag === 'input' && textOf(attributes.get('type')) === 'hidden') return 'Give the value to the action instead of hiding it in the form: action={save.bind(null, id)}, with a function save(id, state, data).'
  if (INSTEAD_OF[tag]) return `<${tag}> is only for src/ui. Use ${INSTEAD_OF[tag]} from '@/ui'.`
  if (tag === 'style') return 'Styles go into a .module.css file next to this one: import styles from \'./….module.css\'.'
  if (!/^[a-z]/.test(tag)) return undefined
  const role = textOf(attributes.get('role'))
  if (role && INSTEAD_OF_ROLE[role]) return `<${tag} role="${role}"> rebuilds a shared component. Use ${INSTEAD_OF_ROLE[role]} from '@/ui'.`
  if (attributes.has('onClick')) return `A <${tag}> can't be reached with the keyboard. Use Button from '@/ui' for something to click.`
  return undefined
}

function importProblem(from: string): string | undefined {
  if (from === 'next/link') return "Use Link from '@/ui' instead of next/link."
  if (from.startsWith('next/font')) return 'The site has two fonts, var(--font-heading) and var(--font-body). Use those instead of next/font.'
  return undefined
}

function attributeProblems(attribute: ts.JsxAttribute, isShared: boolean, own: Set<string>): (string | undefined)[] {
  const name = attribute.name.getText()
  const text = textOf(attribute)
  if (name === 'style') return styleProblems(attribute, isShared, own)
  if (text === undefined) return []
  if (COLOR_ATTRIBUTES.has(name)) {
    const color = foreignColor(text)
    return [color && `${name} uses the color ${color}. Use currentColor, or a token such as "var(--color-primary)".`]
  }
  if (LOADS.has(name) && /^(?:https?:)?\/\//.test(text)) return ['Loads a file from another server, which the browser refuses here. Put the file into public/<feature>/ and use its path, such as "/shop/photo.jpg".']
  if (name === 'className' && !isShared) return [`className="${text}" does nothing: the site has no global classes and no Tailwind. Write a class in a .module.css file next to this one and use className={styles.name}.`]
  return []
}

/** The `style` prop follows the same rules as a CSS file. */
function styleProblems(attribute: ts.JsxAttribute, isShared: boolean, own: Set<string>): (string | undefined)[] {
  const value = attribute.initializer && ts.isJsxExpression(attribute.initializer) ? withoutCast(attribute.initializer.expression) : undefined
  if (!value || !ts.isObjectLiteralExpression(value)) return isShared ? [] : ['Write the object right here, as style={{ … }}, so that it can be checked. Fixed styles belong into a .module.css file.']
  return value.properties.map((property) => {
    if (!ts.isPropertyAssignment(property)) return undefined
    const name = ts.isStringLiteral(property.name) ? property.name.text : property.name.getText().replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    const set = withoutCast(property.initializer)!
    // React takes a number as pixels, except where CSS has plain numbers.
    if (ts.isNumericLiteral(set)) return Number(set.text) === 0 || /^(?:opacity|order|z-index|flex|flex-grow|flex-shrink|grid-row|grid-column|aspect-ratio|scale|--.+)$/.test(name) ? undefined : valueProblem(name, /^(?:font-weight|line-height)$/.test(name) ? set.text : `${set.text}px`)
    if (ts.isStringLiteralLike(set)) return valueProblem(name, set.text) ?? nameProblem(set.text, own)
    if (ts.isTemplateExpression(set)) {
      const fixed = [set.head.text, ...set.templateSpans.map((span) => span.literal.text)]
      return valueProblem(name, fixed.join('1')) ?? nameProblem(fixed.join(' '), own)
    }
    return undefined
  })
}

function withoutCast(node: ts.Expression | undefined): ts.Expression | undefined {
  return node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) ? withoutCast(node.expression) : node
}

function isInStyle(node: ts.Node): boolean {
  for (let each = node.parent; each && !ts.isSourceFile(each); each = each.parent) if (ts.isJsxAttribute(each)) return each.name.getText() === 'style'
  return false
}

/** The text of `name="text"` or `name={'text'}`. */
function textOf(attribute: ts.JsxAttribute | undefined): string | undefined {
  const value = attribute?.initializer
  if (!value) return undefined
  if (ts.isStringLiteral(value)) return value.text
  return ts.isJsxExpression(value) && value.expression && ts.isStringLiteralLike(value.expression) ? value.expression.text : undefined
}
