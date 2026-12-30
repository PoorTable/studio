// Reads acceptance tests as text, before anything in them runs. A test runs in the process that reports
// on it, so what it may do is a short list: use the site like a visitor, and look at what is there.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { follow } from './follow.ts'
import { OWN_GLOBALS } from './test-words.ts'

export interface ReadTest {
  file: string
  line: number
  /** With the names of the groups around it, as the reporter puts it. */
  title: string
  criterion: string
  /** How often it waits for something, which tells how much there is to see. */
  steps: number
  /** The lines of the expectations in it, or in what it calls, that are about something that is there. */
  positives: number[]
}

interface Problem { file: string; line: number; text: string }
interface Listed { call: ts.CallExpression; title: string; criterion: string }

const FOLDER = 'tests/acceptance'
const FROM_SUPPORT = ['expect', 'followMenu', 'test']
const FIXTURES = ['page', 'context', 'browser']
const CALLS = ['describe', 'beforeEach', 'step']
const ONLY_MISSING = "expects only that something is missing or what the address is, which is true on a broken page too, or something that depends on the clock, on chance or on the test itself. Add what a visitor sees once the criterion is true, such as await expect(page.getByText('…')).toBeVisible()."
const LATER = 'Use await, and let the test fail.'

/** The tests in `now`, and why some can't count. `before` has the files as they were, and `own` the criteria that this task may write tests for. */
export function readTests(now: string, before: string, own: string[]): { tests: ReadTest[]; problems: Problem[] } {
  const tests: ReadTest[] = []
  const problems: Problem[] = []
  for (const name of existsSync(now) ? readdirSync(now, { recursive: true, withFileTypes: true }).filter((each) => !each.isDirectory()).map((each) => join(each.parentPath, each.name).slice(now.length + 1)).toSorted() : []) {
    const requirement = /^(R\d+)\.spec\.ts$/.exec(name)?.[1]
    const file = `${FOLDER}/${name}`
    if (!requirement) {
      problems.push({ file, line: 1, text: 'This folder has only one file for each requirement, such as R1.spec.ts.' })
      continue
    }
    const text = readFileSync(join(now, name), 'utf8')
    const read = readFile(text, requirement)
    const old = join(before, name)
    if (read.problems.length === 0 && existsSync(old)) read.problems.push(...changedTests(readFileSync(old, 'utf8'), text, own))
    // Whoever works on another task can't change these tests, so only the task that writes one hears about it.
    if (read.problems.length === 0) read.problems.push(...read.tests.filter(({ criterion, positives }) => own.includes(criterion) && positives.length === 0).map(({ line, title }) => ({ line, text: `"${title}" ${ONLY_MISSING}` })))
    tests.push(...read.tests.map((each) => ({ file, ...each })))
    problems.push(...read.problems.map((each) => ({ file, ...each })))
  }
  return { tests, problems }
}

const parse = (text: string) => ts.createSourceFile('test.ts', text, ts.ScriptTarget.Latest, true)
const lineOf = (node: ts.Node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1

function readFile(text: string, requirement: string): { tests: Omit<ReadTest, 'file'>[]; problems: Omit<Problem, 'file'>[] } {
  const [broken] = ts.transpileModule(text, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext } }).diagnostics ?? []
  if (broken) {
    const line = broken.file ? broken.file.getLineAndCharacterOfPosition(broken.start ?? 0).line + 1 : 1
    return { tests: [], problems: [{ line, text: `This isn't valid TypeScript: ${ts.flattenDiagnosticMessageText(broken.messageText, ' ')}` }] }
  }
  const { source, problems: strays, positives } = follow(text)
  const problems: (Omit<Problem, 'file'> & { at: number })[] = []
  const add = (node: ts.Node, problem: string | undefined) => {
    if (problem) problems.push({ line: lineOf(node), text: problem, at: node.getStart() })
  }
  const listed = listTests(source.statements, [], requirement, add)
  const seen = new Set<string>()
  for (const { call, title } of listed) {
    if (seen.has(title)) add(call, `There is another test with the same title. Give each one its own.`)
    seen.add(title)
  }
  const comment = text.split('\n').findIndex((line) => /@ts-(?:nocheck|ignore|expect-error)/.test(line))
  if (comment !== -1) problems.push({ line: comment + 1, at: 0, text: "Comments such as @ts-ignore hide mistakes. Remove it and fix what it hides." })
  checkWords(source, new Set(listed.map(({ call }) => call)), requirement, add)
  strays.forEach(({ node, text: problem }) => add(node, problem))
  // One mistake can break several rules, and the first one says it best.
  const first = [...Map.groupBy(problems.toSorted((a, b) => a.line - b.line || a.at - b.at), ({ line }) => line).values()].map(([each]) => each!)
  return {
    tests: listed.filter(({ criterion }) => criterion !== '').map(({ call, title, criterion }) => ({ line: lineOf(call), title, criterion, steps: count(call, ts.isAwaitExpression), positives: positives(call) })),
    problems: first.map(({ line, text: problem }) => ({ line, text: problem })),
  }
}

type Add = (node: ts.Node, problem: string | undefined) => void

/** What a statement calls: `test` or `test.describe`. */
function calls(statement: ts.Statement, name: string): ts.CallExpression | undefined {
  return ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) && statement.expression.expression.getText() === name ? statement.expression : undefined
}

/** The tests at the top of the file and in its groups. Their number is known before they run. */
function listTests(statements: readonly ts.Statement[], groups: string[], requirement: string, add: Add): Listed[] {
  return statements.flatMap((statement): Listed[] => {
    const group = calls(statement, 'test.describe')
    if (group) {
      const [name, body] = group.arguments
      if (group.arguments.length === 2 && ts.isStringLiteralLike(name!) && isFunction(body!) && ts.isBlock(body.body)) return listTests(body.body.statements, [...groups, name.text], requirement, add)
      add(group, "Write a group as test.describe('…', () => { … }).")
      return []
    }
    const call = calls(statement, 'test')
    if (!call) return []
    const [title, body] = call.arguments
    const known = { call, title: '', criterion: '' }
    if (!title || !ts.isStringLiteralLike(title)) {
      add(call, `Write the title as plain text: test('${requirement}.1: …', async ({ page }) => { … }).`)
      return [known]
    }
    known.title = [...groups, title.text].join(' › ')
    if (call.arguments.length !== 2 || !isFunction(body!)) add(call, 'A test has a title and a function, and nothing else.')
    const criterion = /^(R\d+\.\d+)(?::|\s)/.exec(title.text)?.[1]
    if (criterion?.startsWith(`${requirement}.`)) known.criterion = criterion
    else add(call, `The title starts with the criterion that it tests, and here that is one of ${requirement}: '${requirement}.1: …'.`)
    return [known]
  })
}

const isFunction = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression => ts.isArrowFunction(node) || ts.isFunctionExpression(node)

/** Every word in the file has to be one that a visitor's test needs. */
function checkWords(source: ts.SourceFile, inPlainSight: Set<ts.CallExpression>, requirement: string, add: Add): void {
  const declared = new Set<string>()
  const collect = (node: ts.Node) => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node) || ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassLike(node) || ts.isImportSpecifier(node)) && node.name && ts.isIdentifier(node.name)) declared.add(node.name.text)
    ts.forEachChild(node, collect)
  }
  collect(source)

  const visit = (node: ts.Node) => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return
    if (ts.isImportDeclaration(node)) return add(node, importProblem(node))
    if (ts.isExportDeclaration(node) || ts.isExportAssignment(node) || node.kind === ts.SyntaxKind.ExportKeyword) return add(node, 'A file of tests exports nothing. Remove export.')
    if (ts.isTryStatement(node)) add(node, `A test with try goes on after a failure and shows nothing. ${LATER}`)
    if (node.kind === ts.SyntaxKind.ImportKeyword || ts.isMetaProperty(node)) add(node, 'Tests import only from \'../support\', at the top of the file.')
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText()
      if (name === 'test' && !inPlainSight.has(node)) add(node, 'Every test stands at the top of the file or of a group, not in a condition, a loop or a function.')
      if (name === 'test' || name === 'test.beforeEach') node.arguments.filter(isFunction).forEach((each) => add(each, parameterProblem(each)))
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'goto') add(node.expression.name, addressProblem(node.arguments[0]))
    }
    if (ts.isIdentifier(node)) add(node, wordProblem(node, declared, requirement))
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(source, visit)
}

function importProblem({ moduleSpecifier, importClause }: ts.ImportDeclaration): string | undefined {
  const from = (moduleSpecifier as ts.StringLiteral).text
  const names = importClause?.namedBindings && !importClause.name && ts.isNamedImports(importClause.namedBindings) ? importClause.namedBindings.elements : undefined
  const onlyTypes = importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword || (names && names.length > 0 && names.every((each) => each.isTypeOnly))
  if (from === '@playwright/test' && onlyTypes) return undefined
  if (from === '../support' && names?.every((each) => !each.propertyName && FROM_SUPPORT.includes(each.name.text))) return undefined
  return `Tests import only from '../support': import { ${FROM_SUPPORT.join(', ')} } from '../support'. Types may come from '@playwright/test'.`
}

function parameterProblem({ parameters }: ts.ArrowFunction | ts.FunctionExpression): string | undefined {
  const [first, ...others] = parameters
  if (!first) return undefined
  const isPlain = others.length === 0 && ts.isObjectBindingPattern(first.name) && first.name.elements.every((each) => !each.propertyName && !each.initializer && !each.dotDotDotToken && ts.isIdentifier(each.name) && FIXTURES.includes(each.name.text))
  return isPlain ? undefined : 'A test takes { page }, and { page, browser } or { page, context } when there is a second visitor or a second tab.'
}

function addressProblem(address: ts.Expression | undefined): string | undefined {
  const text = address && (ts.isStringLiteralLike(address) ? address.text : ts.isTemplateExpression(address) ? address.head.text : undefined)
  return text !== undefined && /^\/(?![/\\])/.test(text) ? undefined : "Write the address right here, and goto('…') starts with a slash: page.goto('/shop')."
}

/** A word that stands for itself, and not for a part of something else. */
function wordProblem(node: ts.Identifier, declared: Set<string>, requirement: string): string | undefined {
  const { parent, text } = node
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return undefined
  if ((ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node) return undefined
  if (ts.isBindingElement(parent) && parent.propertyName === node) return undefined
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return undefined
  if (text === 'test') return testProblem(node, requirement)
  if (OWN_GLOBALS.has(text)) return undefined
  if (declared.has(text) && !(text in globalThis) && !['require', 'module', 'exports', 'arguments'].includes(text)) return undefined
  return `Tests can't use "${text}". They do what a visitor does with page, and look at the result with expect.`
}

function testProblem(node: ts.Identifier, requirement: string): string | undefined {
  const isCall = (each: ts.Node) => ts.isCallExpression(each.parent) && each.parent.expression === each
  if (isCall(node)) return undefined
  if (!ts.isPropertyAccessExpression(node.parent) || node.parent.expression !== node) return `Call test directly: test('${requirement}.1: …', async ({ page }) => { … }).`
  if (CALLS.includes(node.parent.name.text) && isCall(node.parent)) return undefined
  let whole: ts.Node = node.parent
  while (ts.isPropertyAccessExpression(whole.parent)) whole = whole.parent
  return `${whole.getText()} isn't allowed, because every test has to run and to count. Write test('${requirement}.1: …', async ({ page }) => { … }).`
}

function count(node: ts.Node, is: (node: ts.Node) => boolean): number {
  let found = 0
  const visit = (each: ts.Node) => {
    if (is(each)) found++
    ts.forEachChild(each, visit)
  }
  visit(node)
  return found
}

/** Everything in the old file, except the tests of this task's own criteria, has to be in the new one word for word. */
function changedTests(before: string, now: string, own: string[]): Omit<Problem, 'file'>[] {
  const words = (node: ts.Node) => node.getText().replace(/\s+/g, ' ')
  const isOwn = (statement: ts.Statement) => own.includes(titleOf(statement)?.match(/^R\d+\.\d+/)?.[0] ?? '')
  const all = pieces(parse(now).statements)
  const kept = new Set(all.map(words))
  return pieces(parse(before).statements).filter((each) => !ts.isImportDeclaration(each) && !isOwn(each) && !kept.has(words(each))).map((each) => {
    const title = titleOf(each)
    const same = title === undefined ? undefined : all.find((other) => titleOf(other) === title)
    return { line: same ? lineOf(same) : 1, text: `${title === undefined ? words(each).slice(0, 100) : `The test "${title}"`} belongs to an earlier task. Put it back as it was` }
  })
}

const pieces = (statements: readonly ts.Statement[]): ts.Statement[] => statements.flatMap((statement) => {
  const body = calls(statement, 'test.describe')?.arguments[1]
  return body && isFunction(body) && ts.isBlock(body.body) ? pieces(body.body.statements) : [statement]
})

function titleOf(statement: ts.Statement): string | undefined {
  const title = calls(statement, 'test')?.arguments[0]
  return title && ts.isStringLiteralLike(title) ? title.text : undefined
}
