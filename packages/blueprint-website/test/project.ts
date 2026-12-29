import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { create } from '../src/create.ts'
import { STARTER } from '../src/starter.ts'

export function write(folder: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), text)
  }
}

/** A new project, without its packages, plus these files. */
export async function newProject(t: TestContext, files: Record<string, string> = {}, name = 'Two & Two'): Promise<string> {
  const folder = join(tempFolder(t), 'site')
  await create(folder, name)
  write(folder, files)
  return folder
}

/** Runs one of the project's checks on it, and returns the lines that it prints. */
export function check(folder: string, name: 'modules' | 'design' | 'circles'): Promise<{ code: number; lines: string[] }> {
  const file = join(STARTER, 'checks', `${name}.ts`)
  const script = name === 'circles' ? ['--input-type=module', '-e', `import { circles } from ${JSON.stringify(file)}; import { report } from ${JSON.stringify(join(STARTER, 'checks/files.ts'))}; report('circles', circles())`] : [file]
  return new Promise((resolve) => {
    execFile(process.execPath, script, { cwd: folder }, (error, output, errors) => {
      resolve({ code: Number(error?.code ?? 0), lines: (output + errors).trim().split('\n') })
    })
  })
}
