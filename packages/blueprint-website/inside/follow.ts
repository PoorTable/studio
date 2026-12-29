// Follows every value through a file of acceptance tests, without running it. The page, and everything
// that comes from it, leads to the inner parts of the program that runs the tests. So it may stand in two
// places only: where a listed method is called on it, and in expect(…). What can't be followed is refused,
// so a new way of writing something is never a way around.
import ts from 'typescript'
import {
  EXPECTATIONS, LOCATOR_OPTIONS, MADE_WITH_NEW, MAY_SHOW_NOTHING, neverProblem, OWN_GLOBALS, PURE_FUNCTIONS, SHOWS_NOTHING, SITE_METHODS, SITE_PARTS, STAND_INS, STATIC_MEMBERS,
  TAKES_FUNCTION, TAKES_LOCATOR, unlistedProblem, VISITOR_OPTIONS,
} from './test-words.ts'
import { anyNumberOf, DATA, isPlain, join, listOf, MIXED, NOTHING, objectOf, same, SEALED, SITE, UNKNOWN, type OwnFunction, type Value } from './values.ts'

export interface Followed {
  problems: { node: ts.Node; text: string }[]
  /** The lines of the expectations that a test can reach and that are about something that is there. */
  positives(test: ts.Node): number[]
}

const MOST_ROUNDS = 40
const ONLY_THIS = 'It comes from the page, so there are only two things to do with it: call one of its methods right on it, as in page.getByRole(\'button\', { name: \'Save\' }).click(), or give it to expect(…).'
const UNCLEAR = 'This can\'t be followed, because it is something from the page in one case and something else in another. Use a name of its own for each.'
const FIXTURES: Value = { is: 'object', fields: new Map(['page', 'context', 'browser'].map((name) => [name, SITE])) }
const ASSIGNS = new Set([ts.SyntaxKind.EqualsToken, ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken])
const COMPARES = new Set([ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken])

/** Reads a file until there's nothing more to learn about what its names stand for, and returns what is wrong in it. */
export function follow(text: string): { source: ts.SourceFile } & Followed {
  const source = ts.createSourceFile('test.ts', text, ts.ScriptTarget.Latest, true)
  const program = ts.createProgram(['test.ts'], { noLib: true, noResolve: true, target: ts.ScriptTarget.ESNext, types: [] }, {
    getSourceFile: (name) => (name === 'test.ts' ? source : undefined), getDefaultLibFileName: () => 'lib.d.ts', writeFile: () => {}, getCurrentDirectory: () => '/', getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true, getNewLine: () => '\n', fileExists: (name) => name === 'test.ts', readFile: () => undefined,
  })
  const reader = new Reader(program.getTypeChecker())
  let rounds = 0
  do reader.read(source)
  while (reader.hasLearned && ++rounds < MOST_ROUNDS)
  if (reader.hasLearned) reader.problems.push({ node: source, text: 'This file is too tangled to follow. Write the tests more simply.' })
  return { source, problems: reader.problems, positives: (test) => reader.positivesIn(test) }
}

class Reader {
  problems: Followed['problems'] = []
  hasLearned = false
  readonly #names = new Map<ts.Symbol, Value>()
  readonly #returns = new Map<ts.Node, Value>()
  #calls: { from: ts.Node; to: OwnFunction }[] = []
  #positives: ts.Node[] = []
  readonly #around: OwnFunction[] = []
  readonly #types: ts.TypeChecker

  constructor(types: ts.TypeChecker) {
    this.#types = types
  }

  read(source: ts.SourceFile): void {
    this.problems = []
    this.hasLearned = false
    this.#calls = []
    this.#positives = []
    source.statements.forEach((each) => this.#statement(each))
  }

  positivesIn(test: ts.Node): number[] {
    const reached = new Set<ts.Node>([test])
    const isIn = (node: ts.Node, place: ts.Node) => node.pos >= place.pos && node.end <= place.end
    for (const place of reached) for (const { from, to } of this.#calls) if (isIn(from, place)) reached.add(to)
    const found = this.#positives.filter((node) => [...reached].some((place) => isIn(node, place)))
    return [...new Set(found.map((node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1))]
  }

  /** What comes of it isn't followed any further, so one mistake is one problem. */
  #refuse(node: ts.Node, text: string): Value {
    this.problems.push({ node, text })
    return UNKNOWN
  }

  /** For whatever isn't allowed where it stands. */
  #misused(node: ts.Node, value: Value): Value {
    const written = node.getText().replace(/\s+/g, ' ').slice(0, 60)
    switch (value.is) {
      case 'mixed': return this.#refuse(node, UNCLEAR)
      case 'function': return this.#refuse(node, `${written} is a function. Call it, or give it to a method of a list, such as map.`)
      case 'builtin': return this.#refuse(node, `Use ${value.name} directly, as in ${value.name === 'expect' ? 'expect(page.getByText(\'…\')).toBeVisible()' : `${value.name}${STATIC_MEMBERS[value.name] ? `.${STATIC_MEMBERS[value.name]![0]}` : ''}(…)`}, and don't hand it on.`)
      case 'expectation': return this.#refuse(node, 'An expectation needs its end, such as expect(…).toBeVisible().')
      default: return this.#refuse(node, `${written} can't be used like this. ${ONLY_THIS}`)
    }
  }

  // What names stand for.

  #learn(name: ts.Node, value: Value): void {
    const symbol = this.#types.getSymbolAtLocation(name)
    if (!symbol) return
    const before = this.#names.get(symbol)
    const now = join([before ?? UNKNOWN, value])
    if (same(before ?? UNKNOWN, now)) return
    this.#names.set(symbol, now)
    this.hasLearned = true
  }

  #named(node: ts.Identifier, symbol = this.#types.getSymbolAtLocation(node)): Value {
    if (!symbol?.declarations?.length) return node.text === 'undefined' ? NOTHING : ['NaN', 'Infinity'].includes(node.text) ? DATA : OWN_GLOBALS.has(node.text) ? { is: 'builtin', name: node.text } : MIXED
    const [declaration] = symbol.declarations
    if (ts.isImportSpecifier(declaration!)) return { is: 'builtin', name: node.text }
    return this.#names.get(symbol) ?? UNKNOWN
  }

  /** Gives the names in `const { a, b } = …` what they stand for. */
  #bind(name: ts.BindingName, value: Value): void {
    if (ts.isIdentifier(name)) return void (OWN_GLOBALS.has(name.text) ? this.#refuse(name, `${name.text} already means something else. Use another name.`) : this.#learn(name, value))
    if (ts.isArrayBindingPattern(name)) {
      if (!isPlain(value) && value.is !== 'list') return void this.#misused(name.parent, value)
      name.elements.forEach((each, index) => {
        if (ts.isOmittedExpression(each)) return
        if (value.is !== 'list') return this.#bind(each.name, value)
        if (each.dotDotDotToken) return this.#bind(each.name, value.items ? listOf(value.items.slice(index)) : anyNumberOf(value.each))
        this.#bind(each.name, value.items ? value.items[index] ?? NOTHING : value.each)
      })
      return
    }
    if (!isPlain(value) && value.is !== 'object') return void this.#misused(name.parent, value)
    for (const each of name.elements) {
      const from = each.propertyName ?? each.name
      const problem = ts.isIdentifier(from) || ts.isStringLiteral(from) ? neverProblem(from.text) : 'Write names out instead of putting them together in […].'
      if (problem) this.#refuse(from, problem)
      else if (value.is !== 'object') this.#bind(each.name, value)
      else if (each.dotDotDotToken) this.#misused(each, SITE)
      else this.#bind(each.name, value.fields.get((from as ts.Identifier).text) ?? NOTHING)
    }
  }

  /** What names in a pattern stand for when nothing is given: `{ count = 1 }`. */
  #defaults(name: ts.BindingName): void {
    if (ts.isIdentifier(name)) return
    for (const each of name.elements) {
      if (ts.isOmittedExpression(each)) continue
      if (each.initializer) this.#bind(each.name, this.#value(each.initializer))
      this.#defaults(each.name)
    }
  }

  #assign(target: ts.Expression, value: Value): void {
    const to = bare(target)
    if (ts.isIdentifier(to)) {
      if (this.#named(to).is === 'builtin') this.#refuse(to, `${to.text} can't be changed. Use a name of your own.`)
      else this.#learn(to, value)
    } else if (ts.isPropertyAccessExpression(to) || ts.isElementAccessExpression(to)) {
      const owner = this.#value(to.expression)
      if (!isPlain(owner)) this.#misused(to, owner)
      else if (!isPlain(value)) this.#misused(to, value)
      else this.#part(to, owner)
    } else if (ts.isArrayLiteralExpression(to) && (isPlain(value) || value.is === 'list')) {
      to.elements.forEach((each, index) => (ts.isSpreadElement(each) ? this.#refuse(each, 'Take the rest of a list with .slice(…).') : this.#assign(each, value.is === 'list' ? value.items?.[index] ?? value.each : value)))
    } else this.#refuse(to, 'This can\'t be followed. Give each name its value in a line of its own.')
  }

  // Statements.

  #statement(node: ts.Node): void {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node)) return
    if (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(({ kind }) => kind === ts.SyntaxKind.DeclareKeyword)) return void this.#refuse(node, 'declare names something that isn\'t in this file. Remove it.')
    if (ts.isVariableDeclarationList(node)) return node.declarations.forEach((each) => this.#declaration(each))
    if (ts.isVariableStatement(node)) return this.#statement(node.declarationList)
    if (ts.isFunctionDeclaration(node)) {
      if (node.name) this.#bind(node.name, { is: 'function', nodes: new Set([node]) })
      return this.#function(node)
    }
    if (ts.isExpressionStatement(node)) return void this.#value(node.expression)
    if (ts.isReturnStatement(node)) {
      const value = node.expression ? this.#value(node.expression) : NOTHING
      const around = this.#around.at(-1)
      return around && this.#return(around, value)
    }
    if (ts.isForOfStatement(node)) return this.#forOf(node)
    if (ts.isForInStatement(node)) {
      const over = this.#value(node.expression)
      if (!isPlain(over)) this.#misused(node.expression, over)
      this.#each(node.initializer, DATA)
      return this.#statement(node.statement)
    }
    if (ts.isForStatement(node)) {
      if (node.initializer) ts.isVariableDeclarationList(node.initializer) ? this.#statement(node.initializer) : this.#value(node.initializer)
      for (const each of [node.condition, node.incrementor]) if (each) this.#value(each)
      return this.#statement(node.statement)
    }
    if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      this.#value(node.expression)
      for (const each of ts.isIfStatement(node) ? [node.thenStatement, node.elseStatement] : [node.statement]) if (each) this.#statement(each)
      return
    }
    if (ts.isSwitchStatement(node)) {
      this.#plain(node.expression)
      for (const each of node.caseBlock.clauses) {
        if (ts.isCaseClause(each)) this.#plain(each.expression)
        each.statements.forEach((inner) => this.#statement(inner))
      }
      return
    }
    if (ts.isBlock(node)) return node.statements.forEach((each) => this.#statement(each))
    if (ts.isLabeledStatement(node)) return this.#statement(node.statement)
    if (ts.isThrowStatement(node)) return void this.#plain(node.expression)
    if (ts.isEmptyStatement(node) || ts.isBreakOrContinueStatement(node)) return
    this.#refuse(node, 'Tests can\'t be followed through this. Write them with const, let, functions, if and for … of only. A helper is a function that takes page.')
  }

  #declaration({ name, initializer, parent }: ts.VariableDeclaration): void {
    this.#defaults(name)
    // In a loop, the list says what the name stands for.
    if (initializer) this.#bind(name, this.#value(initializer))
    else if (!ts.isForOfStatement(parent.parent) && !ts.isForInStatement(parent.parent)) this.#bind(name, NOTHING)
  }

  #forOf(node: ts.ForOfStatement): void {
    const over = this.#value(node.expression)
    if (!isPlain(over) && over.is !== 'list') this.#misused(node.expression, over)
    this.#each(node.initializer, over.is === 'list' ? over.each : over.is === 'unknown' ? over : DATA)
    this.#statement(node.statement)
  }

  #each(name: ts.ForInitializer, value: Value): void {
    if (!ts.isVariableDeclarationList(name)) return this.#assign(name, value)
    for (const each of name.declarations) {
      this.#defaults(each.name)
      this.#bind(each.name, value)
    }
  }

  // Functions.

  #function(node: OwnFunction): void {
    if (node.asteriskToken) this.#refuse(node, 'A function with * can\'t be followed. Return a list instead.')
    for (const { name, initializer } of node.parameters) {
      this.#defaults(name)
      if (initializer) this.#bind(name, this.#value(initializer))
    }
    this.#around.push(node)
    if (node.body && ts.isBlock(node.body)) {
      this.#statement(node.body)
      this.#return(node, NOTHING)
    } else if (node.body) this.#return(node, this.#value(node.body))
    this.#around.pop()
  }

  #return(from: OwnFunction, value: Value): void {
    const before = this.#returns.get(from) ?? UNKNOWN
    const now = join([before, value])
    if (same(before, now)) return
    this.#returns.set(from, now)
    this.hasLearned = true
  }

  /** Calls functions of the test's own. `others` is what any further parameter gets. */
  #run(from: ts.Node, nodes: Iterable<OwnFunction>, given: Value[], others: Value = NOTHING): Value {
    return join([...nodes].map((node) => {
      this.#calls.push({ from, to: node })
      node.parameters.forEach(({ name, dotDotDotToken }, index) => {
        const rest = given.slice(index)
        this.#bind(name, !dotDotDotToken ? rest[0] ?? others : others.is === 'nothing' ? listOf(rest) : anyNumberOf(join([...rest, others])))
      })
      return this.#returns.get(node) ?? UNKNOWN
    }))
  }

  // Expressions.

  /** The value of something that has to be the test's own data. */
  #plain(node: ts.Expression): Value {
    const value = this.#value(node)
    return isPlain(value) ? value : this.#misused(node, value)
  }

  #value(node: ts.Expression): Value {
    if (isWrapped(node) || ts.isAwaitExpression(node)) return this.#value(node.expression)
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || ts.isBigIntLiteral(node) || ts.isRegularExpressionLiteral(node)) return DATA
    if (ts.isIdentifier(node)) return this.#named(node)
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const itself: Value = { is: 'function', nodes: new Set([node]) }
      if (node.name) this.#bind(node.name, itself)
      this.#function(node)
      return itself
    }
    if (ts.isCallExpression(node)) return this.#call(node)
    if (ts.isNewExpression(node)) return this.#new(node)
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return this.#part(node, this.#value(node.expression))
    if (ts.isArrayLiteralExpression(node)) return this.#list(node)
    if (ts.isObjectLiteralExpression(node)) return this.#object(node)
    if (ts.isBinaryExpression(node)) return this.#binary(node)
    if (ts.isConditionalExpression(node)) {
      this.#value(node.condition)
      return join([this.#value(node.whenTrue), this.#value(node.whenFalse)])
    }
    if (ts.isTemplateExpression(node)) {
      node.templateSpans.forEach(({ expression }) => this.#plain(expression))
      return DATA
    }
    if (ts.isTypeOfExpression(node) || ts.isVoidExpression(node)) {
      this.#value(node.expression)
      return ts.isVoidExpression(node) ? NOTHING : DATA
    }
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken) this.#value(node.operand)
      else this.#plain(node.operand)
      return DATA
    }
    if (ts.isDeleteExpression(node)) {
      this.#assign(node.expression, NOTHING)
      return DATA
    }
    switch (node.kind) {
      case ts.SyntaxKind.TrueKeyword: case ts.SyntaxKind.FalseKeyword: return DATA
      case ts.SyntaxKind.NullKeyword: return NOTHING
      case ts.SyntaxKind.ThisKeyword: return this.#refuse(node, 'this can\'t be followed. Give what a function needs as a parameter.')
      default: return this.#refuse(node, 'This can\'t be followed. Write it more simply, with const, functions, if and for … of.')
    }
  }

  #binary({ left, operatorToken: { kind }, right }: ts.BinaryExpression): Value {
    if (ASSIGNS.has(kind)) {
      const value = this.#value(right)
      this.#assign(left, value)
      return value
    }
    if (kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment) {
      this.#plain(left)
      this.#plain(right)
      return DATA
    }
    const [a, b] = [this.#value(left), this.#value(right)]
    if (kind === ts.SyntaxKind.CommaToken) return b
    // On the left of &&, what counts as false is never something from the page.
    if (kind === ts.SyntaxKind.AmpersandAmpersandToken) return a.is === 'unknown' ? a : a.is === 'data' ? join([a, b]) : b
    if (kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken) return join([a, b])
    if (COMPARES.has(kind) && (a.is === 'nothing' || b.is === 'nothing')) return DATA
    if (!isPlain(a)) this.#misused(left, a)
    if (!isPlain(b)) this.#misused(right, b)
    return DATA
  }

  #list(node: ts.ArrayLiteralExpression): Value {
    let isCounted = true
    const items = node.elements.flatMap((each): Value[] => {
      if (!ts.isSpreadElement(each)) return [ts.isOmittedExpression(each) ? NOTHING : this.#value(each)]
      const value = this.#value(each.expression)
      if (value.is === 'list' && value.items) return value.items
      isCounted = false
      return [value.is === 'list' ? value.each : value.is === 'unknown' ? value : isPlain(value) ? DATA : this.#misused(each, value)]
    })
    return isCounted ? listOf(items) : anyNumberOf(join(items))
  }

  #object(node: ts.ObjectLiteralExpression): Value {
    const fields = new Map<string, Value>()
    let spread: ts.Node | undefined
    for (const each of node.properties) {
      if (ts.isSpreadAssignment(each)) {
        const value = this.#value(each.expression)
        if (value.is === 'object') value.fields.forEach((field, name) => fields.set(name, field))
        else if (!isPlain(value)) this.#misused(each, value)
        else if (value.is !== 'nothing') spread = value.is === 'data' ? each : spread
        continue
      }
      if (ts.isAccessor(each)) {
        this.#refuse(each, 'get and set can\'t be followed. Write a function.')
        continue
      }
      if (ts.isComputedPropertyName(each.name)) {
        this.#refuse(each.name, 'Write names out instead of putting them together in […].')
        continue
      }
      const name = each.name.text
      const value = ts.isPropertyAssignment(each) ? this.#value(each.initializer) : ts.isShorthandPropertyAssignment(each) ? this.#named(each.name, this.#types.getShorthandAssignmentValueSymbol(each)) : this.#method(each)
      // `await` calls a function named `then` by itself, and with something that nobody could follow.
      const problem = name === '__proto__' || !isPlain(value) ? neverProblem(name) : undefined
      if (problem) this.#refuse(each.name, problem)
      else fields.set(name, value)
    }
    const whole = objectOf(fields)
    return spread && !isPlain(whole) ? this.#refuse(spread, 'Name each part here instead of using …, because this object also holds something from the page or a function.') : whole
  }

  #method(node: ts.MethodDeclaration): Value {
    this.#function(node)
    return { is: 'function', nodes: new Set([node]) }
  }

  /** `list.length`, `list[0]` or `page.keyboard`: a part that isn't called. */
  #part(node: ts.PropertyAccessExpression | ts.ElementAccessExpression, of: Value): Value {
    const at = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression
    const name = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isStringLiteralLike(at) || ts.isNumericLiteral(at) ? at.text : undefined
    if (name === undefined) return this.#refuse(at, 'Between […] only a number may stand. For a list, use for … of or .at(…).')
    const problem = neverProblem(name)
    if (problem) return this.#refuse(at, problem)
    switch (of.is) {
      case 'unknown': case 'nothing': case 'data': return of
      case 'site':
        if (SITE_PARTS.has(name)) return SITE
        // Of an error in the page.
        if (name === 'message') return DATA
        return this.#refuse(at, SITE_METHODS.has(name) ? `Call ${name} right here: ${name}(…).` : unlistedProblem(name))
      case 'object': return of.fields.get(name) ?? NOTHING
      case 'list': return ts.isNumericLiteral(at) ? of.items?.[Number(name)] ?? of.each : name === 'length' ? DATA : this.#misused(node, SITE)
      case 'expectation': return name === 'not' ? { is: 'expectation', negated: !of.negated } : name === 'resolves' ? of : this.#refuse(at, EXPECTATIONS.has(name) ? `Call ${name}: expect(…).${name}().` : unlistedProblem(name))
      case 'builtin':
        if (of.name === 'expect' && name === 'not') return of
        return STATIC_MEMBERS[of.name]?.includes(name) ? DATA : this.#refuse(at, this.#notOf(of.name, name))
      default: return this.#misused(node.expression, of)
    }
  }

  #notOf(owner: string, name: string): string {
    if (owner === 'expect') return unlistedProblem(name)
    return STATIC_MEMBERS[owner] ? `Of ${owner}, tests use only ${STATIC_MEMBERS[owner].join(', ')}.` : `Call ${owner} directly.`
  }

  // Calls.

  /** What is given to a call. A spread list can be any number of things. */
  #given(node: ts.CallExpression | ts.NewExpression): Value[] {
    return (node.arguments ?? []).map((each) => {
      if (!ts.isSpreadElement(each)) return this.#value(each)
      const value = this.#value(each.expression)
      return isPlain(value) ? DATA : this.#misused(each, value)
    })
  }

  /** Refuses what may not be given to code that isn't the test's own. */
  #check(node: ts.CallExpression | ts.NewExpression, given: Value[], mayHave: (value: Value, name?: string) => boolean = () => false): void {
    const fits = (value: Value, name?: string): boolean => isPlain(value) || mayHave(value, name)
      || (value.is === 'list' && fits(value.each) && (value.items ?? []).every((each) => fits(each))) || (value.is === 'object' && [...value.fields].every(([field, each]) => fits(each, field)))
    given.forEach((value, index) => {
      if (!fits(value)) this.#misused(node.arguments![index]!, value)
    })
  }

  #new(node: ts.NewExpression): Value {
    const made = bare(node.expression)
    const isKnown = ts.isIdentifier(made) ? this.#isBuiltin(made, MADE_WITH_NEW)
      : ts.isPropertyAccessExpression(made) && ts.isIdentifier(made.expression) && this.#isBuiltin(made.expression, new Set(['Intl'])) && STATIC_MEMBERS.Intl!.includes(made.name.text)
    if (!isKnown) return this.#refuse(node, `new ${made.getText().slice(0, 40)}(…) isn't for tests. They make only ${[...MADE_WITH_NEW].join(', ')} and the formats of Intl.`)
    this.#check(node, this.#given(node))
    return DATA
  }

  #isBuiltin(node: ts.Identifier, names: Set<string>): boolean {
    const value = this.#named(node)
    return value.is === 'builtin' && names.has(value.name)
  }

  #call(node: ts.CallExpression): Value {
    const called = bare(node.expression)
    if (ts.isPropertyAccessExpression(called) || ts.isElementAccessExpression(called)) return this.#callPart(node, called)
    const what = this.#value(called)
    if (what.is === 'builtin') return this.#callBuiltin(node, what.name)
    const given = this.#given(node)
    if (what.is === 'function') return this.#run(node, what.nodes, given, node.arguments.some(ts.isSpreadElement) ? DATA : NOTHING)
    return what.is === 'nothing' || what.is === 'unknown' ? what : what.is === 'data' ? this.#refuse(node, 'This isn\'t a function of this file. Call a method right on what it belongs to: name.trim().') : this.#misused(called, what)
  }

  #callBuiltin(node: ts.CallExpression, name: string): Value {
    if (name === 'test') return this.#test(node)
    const given = this.#given(node)
    if (name === 'expect') return this.#expect(node, given)
    if (name === 'followMenu') {
      if (given[0] && given[0].is !== 'site') this.#refuse(node, "Write it as followMenu(page, 'About').")
      this.#check(node, given, (value) => value === given[0])
      return SEALED
    }
    if (!PURE_FUNCTIONS.has(name)) return this.#misused(node.expression, { is: 'builtin', name })
    this.#check(node, given)
    return DATA
  }

  /** A test, or a group, a step or what comes before each test. */
  #test(node: ts.CallExpression, isStep = false): Value {
    return join(node.arguments.map((each) => {
      const value = this.#value(each)
      if (value.is === 'function') return this.#run(node, value.nodes, isStep ? [] : [FIXTURES], SEALED)
      if (!isPlain(value)) this.#misused(each, value)
      return NOTHING
    }))
  }

  #expect(node: ts.CallExpression, given: Value[]): Value {
    this.#check(node, given, (value) => value === given[0] && (value.is === 'site' || (value.is === 'list' && value.each.is === 'site') || value.is === 'function'))
    if (given[0]?.is === 'function') this.#run(node, given[0].nodes, [], SEALED)
    return { is: 'expectation', negated: false }
  }

  #callPart(node: ts.CallExpression, called: ts.PropertyAccessExpression | ts.ElementAccessExpression): Value {
    const of = this.#value(called.expression)
    const name = ts.isPropertyAccessExpression(called) ? called.name.text : undefined
    if (name === undefined || of.is === 'unknown' || of.is === 'nothing' || of.is === 'function' || of.is === 'mixed' || of.is === 'sealed') {
      const what = this.#part(called, of)
      const given = this.#given(node)
      return what.is === 'function' ? this.#run(node, what.nodes, given) : ['unknown', 'nothing', 'mixed'].includes(what.is) ? what : this.#misused(called, what)
    }
    const at = (called as ts.PropertyAccessExpression).name
    if (of.is === 'builtin') return this.#callStatic(node, at, of.name)
    const given = this.#given(node)
    const problem = neverProblem(name)
    if (problem) return this.#refuse(at, problem)
    if (of.is === 'site') return this.#callSite(node, at, given)
    if (of.is === 'expectation') return this.#callExpectation(node, at, given, of.negated)
    if (of.is === 'object') {
      const own = of.fields.get(name)
      return own?.is === 'function' ? this.#run(node, own.nodes, given) : this.#misused(called, own ?? of)
    }
    return of.is === 'list' ? this.#callList(node, at, given, of) : this.#callData(node, at, given)
  }

  #callSite(node: ts.CallExpression, at: ts.Identifier | ts.PrivateIdentifier, given: Value[]): Value {
    const name = at.text
    const brings = SITE_METHODS.get(name)
    if (!brings) return this.#refuse(at, unlistedProblem(name))
    const gives = TAKES_FUNCTION[name]
    this.#check(node, given, (value, field) => value.is === 'sealed' || (value.is === 'function' && !!gives && given.includes(value)) || (value.is === 'site' && TAKES_LOCATOR.has(name) && (field === undefined ? given.includes(value) : LOCATOR_OPTIONS.has(field))))
    given.forEach((value) => value.is === 'function' && this.#run(node, value.nodes, [gives === 'data' ? DATA : SITE], SEALED))
    if (name === 'newContext' || name === 'newPage') {
      const [options] = node.arguments
      const unknown = !options ? [] : ts.isObjectLiteralExpression(options) ? options.properties.filter((each) => !each.name || !VISITOR_OPTIONS.has(each.name.getText())) : [options]
      unknown.forEach((each) => this.#refuse(each, `A second visitor may only have ${[...VISITOR_OPTIONS].join(', ')}, written right here.`))
    }
    return brings === 'site' ? SITE : brings === 'sites' ? anyNumberOf(SITE) : DATA
  }

  #callExpectation(node: ts.CallExpression, at: ts.Identifier | ts.PrivateIdentifier, given: Value[], negated: boolean): Value {
    const name = at.text
    if (!EXPECTATIONS.has(name)) return this.#refuse(at, unlistedProblem(name))
    this.#check(node, given, (value) => value.is === 'sealed' || (value.is === 'function' && name === 'toHaveURL'))
    given.forEach((value) => value.is === 'function' && this.#run(node, value.nodes, [DATA], SEALED))
    if (!negated && !SHOWS_NOTHING.has(name) && !expectsNothing(name, node.arguments[0])) this.#positives.push(at)
    return SEALED
  }

  /** `names.map((name) => …)`: a method of the test's own data. */
  #callData(node: ts.CallExpression, at: ts.Identifier | ts.PrivateIdentifier, given: Value[]): Value {
    return this.#callWithFunctions(node, given, [], DATA, ['map', 'flatMap'].includes(at.text))
  }

  #callWithFunctions(node: ts.CallExpression, given: Value[], gives: Value[], others: Value, keepsAll: boolean): Value {
    this.#check(node, given, (value) => given.includes(value) && (value.is === 'function' || (value.is === 'builtin' && PURE_FUNCTIONS.has(value.name))))
    const brought = join(given.map((value) => (value.is === 'function' ? this.#run(node, value.nodes, gives, others) : NOTHING)))
    if (isPlain(brought) && !keepsAll) return DATA
    return keepsAll ? anyNumberOf(brought) : this.#misused(node, brought)
  }

  /** A list with something from the page in it. */
  #callList(node: ts.CallExpression, at: ts.Identifier | ts.PrivateIdentifier, given: Value[], list: Value & { is: 'list' }): Value {
    if (at.text === 'map') return this.#callWithFunctions(node, given, [list.each, DATA], list, true)
    this.#check(node, given)
    switch (at.text) {
      case 'at': return list.each
      case 'slice': return anyNumberOf(list.each)
      case 'entries': return anyNumberOf(listOf([DATA, list.each]))
      default: return this.#refuse(at, 'For a list of things from the page, there are only for … of, map, at, slice, entries and length.')
    }
  }

  #callStatic(node: ts.CallExpression, at: ts.Identifier | ts.PrivateIdentifier, owner: string): Value {
    const name = at.text
    if (owner === 'test') return this.#test(node, name === 'step')
    const given = this.#given(node)
    if (owner === 'expect') {
      if (name === 'soft' || name === 'poll') return this.#expect(node, given)
      if (!STAND_INS.has(name)) return this.#refuse(at, unlistedProblem(name))
      this.#check(node, given, (value) => value.is === 'sealed' || (value.is === 'builtin' && PURE_FUNCTIONS.has(value.name)))
      return SEALED
    }
    if (!STATIC_MEMBERS[owner]?.includes(name)) return this.#refuse(at, neverProblem(name) ?? this.#notOf(owner, name))
    if (owner === 'Promise') {
      if (given[0]?.is === 'list' || given[0]?.is === 'unknown') return given[0]
      this.#check(node, given)
      return DATA
    }
    if (owner === 'Array' && name === 'from') return this.#callWithFunctions(node, given, [DATA, DATA], DATA, true)
    this.#check(node, given)
    return owner === 'Buffer' ? SEALED : DATA
  }
}

type Wrapped = ts.ParenthesizedExpression | ts.AsExpression | ts.SatisfiesExpression | ts.NonNullExpression | ts.TypeAssertion
/** Parentheses and types change nothing when a test runs. */
const isWrapped = (node: ts.Expression): node is Wrapped => ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)
const bare = (node: ts.Expression): ts.Expression => (isWrapped(node) ? bare(node.expression) : node)

/** `toHaveCount(0)`, `toBe(false)` or `toEqual([])`. */
function expectsNothing(name: string, expected: ts.Expression | undefined): boolean {
  if (expected && ts.isObjectLiteralExpression(expected) && (name === 'toBeVisible' || name === 'toBeAttached')) {
    return expected.properties.some((each) => ts.isPropertyAssignment(each) && ['visible', 'attached'].includes(each.name.getText()) && each.initializer.kind !== ts.SyntaxKind.TrueKeyword)
  }
  return MAY_SHOW_NOTHING.has(name) && !!expected && /^(?:0|false|null|undefined|''|""|``|\[\]|\{\})$/.test(expected.getText())
}
