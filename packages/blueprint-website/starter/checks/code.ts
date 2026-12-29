import { ESLint } from 'eslint'
import { relative } from 'node:path'
import ts from 'typescript'
import { circles } from './circles.ts'
import { report, type Problem } from './files.ts'

report('code', [...typeProblems(), ...await lintProblems(), ...circles()])

function typeProblems(): Problem[] {
  const { config } = ts.readConfigFile('tsconfig.json', (path) => ts.sys.readFile(path))
  const { fileNames, options } = ts.parseJsonConfigFileContent(config, ts.sys, process.cwd())
  const program = ts.createProgram(fileNames, { ...options, incremental: false })
  return ts.getPreEmitDiagnostics(program).map(({ file, start, code, messageText }) => ({
    file: file ? relative(process.cwd(), file.fileName) : 'tsconfig.json',
    line: file ? file.getLineAndCharacterOfPosition(start ?? 0).line + 1 : 1,
    text: `${ts.flattenDiagnosticMessageText(messageText, ' ')} (TypeScript ${code})`,
  }))
}

async function lintProblems(): Promise<Problem[]> {
  // Comments can't switch rules off. To change a rule for the whole site, edit eslint.config.js.
  const results = await new ESLint({ allowInlineConfig: false }).lintFiles(['.'])
  return results.flatMap(({ filePath, messages }) => messages.map(({ line, message, ruleId }) => ({
    file: relative(process.cwd(), filePath), line: line ?? 1, text: `${message}${ruleId ? ` (${ruleId})` : ''}`,
  })))
}
