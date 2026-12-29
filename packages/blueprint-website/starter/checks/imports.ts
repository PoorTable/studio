import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import ts from 'typescript'
import { filesIn } from './files.ts'

export interface Import {
  /** As written: `./week` or `@/ui`. */
  from: string
  line: number
  /** Gone after the types are stripped. */
  onlyTypes: boolean
  /** The file it leads to, or undefined for a package. */
  file: string | undefined
}

export interface Source {
  imports: Import[]
  /** `use client` or `use server`, when the file starts with it. */
  directive: string | undefined
}

/** Every script below `src`, with what it imports. */
export function readSources(): Map<string, Source> {
  return new Map(filesIn('src').filter((file) => /\.tsx?$/.test(file)).map((file) => [file, readSource(file)]))
}

export const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)

export const lineOf = (node: ts.Node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1

function readSource(file: string): Source {
  const source = parse(file)
  const imports: Import[] = []
  const add = (specifier: ts.Node | undefined, node: ts.Node, onlyTypes: boolean) => {
    if (!specifier || !ts.isStringLiteralLike(specifier)) return
    imports.push({ from: specifier.text, line: lineOf(node), onlyTypes, file: resolve(file, specifier.text) })
  }
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) add(node.moduleSpecifier, node, isOnlyTypes(node))
    else if (ts.isExportDeclaration(node)) add(node.moduleSpecifier, node, node.isTypeOnly)
    else if (ts.isImportTypeNode(node)) add(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined, node, true)
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require')) add(node.arguments[0], node, false)
    ts.forEachChild(node, visit)
  }
  visit(source)
  const first = source.statements[0]
  const directive = first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) ? first.expression.text : undefined
  return { imports, directive }
}

function isOnlyTypes({ importClause }: ts.ImportDeclaration): boolean {
  if (!importClause) return false
  if (importClause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true
  const names = importClause.namedBindings
  return !importClause.name && !!names && ts.isNamedImports(names) && names.elements.length > 0 && names.elements.every((each) => each.isTypeOnly)
}

function resolve(from: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.') && !specifier.startsWith('@/')) return undefined
  const path = specifier.startsWith('.') ? normalize(join(dirname(from), specifier)) : join('src', specifier.slice(2))
  const candidates = [path, `${path}.ts`, `${path}.tsx`, join(path, 'index.ts'), join(path, 'index.tsx')]
  return candidates.find((each) => existsSync(each) && statSync(each).isFile()) ?? path
}
