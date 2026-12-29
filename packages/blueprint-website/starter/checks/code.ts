import { ESLint } from 'eslint'
import { relative } from 'node:path'
import ts from 'typescript'
import { circles } from './circles.ts'
import { report, type Problem } from './files.ts'

/** `node checks/code.ts types` looks only at the types, so that several can run next to each other. */
const chosen = process.argv.slice(2)
const wants = (name: string) => chosen.length === 0 || chosen.includes(name)
report('code', [...wants('types') ? typeProblems() : [], ...wants('lint') ? await lintProblems() : [], ...wants('circles') ? circles() : []])

function typeProblems(): Problem[] {
  const { config } = ts.readConfigFile('tsconfig.json', (path) => ts.sys.readFile(path))
  const { fileNames, options } = ts.parseJsonConfigFileContent(config, ts.sys, process.cwd())
  const program = ts.createProgram(fileNames, { ...options, incremental: false })
  return [...ts.getPreEmitDiagnostics(program).map(({ file, start, code, messageText }) => ({
    file: file ? relative(process.cwd(), file.fileName) : 'tsconfig.json',
    line: file ? file.getLineAndCharacterOfPosition(start ?? 0).line + 1 : 1,
    text: `${ts.flattenDiagnosticMessageText(messageText, ' ')} (TypeScript ${code})`,
  })), ...forgottenAwaits(program)]
}

/** A test goes on without waiting when `await` is missing, and passes whatever happens. */
function forgottenAwaits(program: ts.Program): Problem[] {
  const types = program.getTypeChecker()
  return program.getSourceFiles().filter(({ fileName }) => relative(process.cwd(), fileName).startsWith('tests/')).flatMap((source) => {
    const problems: Problem[] = []
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && types.getPropertyOfType(types.getTypeAtLocation(node), 'then') && isLeftAlone(node)) {
        problems.push({ file: relative(process.cwd(), source.fileName), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: "This isn't waited for, so the test passes whatever happens. Write await in front of it." })
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    return problems
  })
}

/** Nothing uses the value, as in `x()`, `void x()` or `isWide && x()`. */
function isLeftAlone(node: ts.Expression): boolean {
  const { parent } = node
  if (ts.isExpressionStatement(parent) || ts.isVoidExpression(parent)) return true
  if (ts.isConditionalExpression(parent) && parent.condition === node) return false
  return (ts.isParenthesizedExpression(parent) || ts.isBinaryExpression(parent) || ts.isConditionalExpression(parent) || ts.isAsExpression(parent)) && isLeftAlone(parent)
}

async function lintProblems(): Promise<Problem[]> {
  // Comments can't switch rules off. To change a rule for the whole site, edit eslint.config.js.
  const results = await new ESLint({ allowInlineConfig: false }).lintFiles(['.'])
  return results.flatMap(({ filePath, messages }) => messages.map(({ line, message, ruleId }) => ({
    file: relative(process.cwd(), filePath), line: line ?? 1, text: `${message}${ruleId ? ` (${ruleId})` : ''}`,
  })))
}
