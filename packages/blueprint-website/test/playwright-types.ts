import ts from 'typescript'
import { SITE_METHODS } from '../inside/test-words.ts'

/** Methods that are listed as bringing plain data, and that bring something of Playwright's own according to its types. */
export function methodsThatReachPlaywright(types: string): string[] {
  const program = ts.createProgram([types], { skipLibCheck: true, strict: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.NodeNext, types: [] })
  const checker = program.getTypeChecker()
  const source = program.getSourceFile(types)!
  const isPlaywrights = (type: ts.Type): boolean => {
    const real = checker.getAwaitedType(type) ?? type
    if (real.isUnion()) return real.types.some(isPlaywrights)
    if (checker.isArrayType(real)) return checker.getTypeArguments(real as ts.TypeReference).some(isPlaywrights)
    const isDeclaredThere = real.symbol?.declarations?.some((each) => ts.isInterfaceDeclaration(each) && each.getSourceFile() === source)
    return !!isDeclaredThere && real.getProperties().some((each) => checker.getTypeOfSymbolAtLocation(each, source).getCallSignatures().length > 0)
  }
  const found = new Set<string>()
  const seen = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isMethodSignature(node) && ts.isInterfaceDeclaration(node.parent) && SITE_METHODS.get(node.name.getText()) === 'data') {
      seen.add(node.name.getText())
      if (isPlaywrights(checker.getSignatureFromDeclaration(node)!.getReturnType())) found.add(`${node.parent.name.text}.${node.name.getText()}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  const unknown = [...SITE_METHODS].filter(([name, brings]) => brings === 'data' && !seen.has(name)).map(([name]) => `${name}, which Playwright doesn't have`)
  return [...found, ...unknown]
}
