import { cp, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { applyLook } from './look/apply.ts'
import { plainLook } from './look/plain.ts'
import { STARTER } from './starter.ts'

/** What work on the starter itself may have left there. */
const NEVER_COPIED = new Set(['node_modules', '.next', 'data', 'test-results', 'next-env.d.ts', 'tsconfig.tsbuildinfo'])

/** What may be in the folder before the project is. */
const NOT_IN_THE_WAY = new Set(['.git', '.studio', '.DS_Store'])

/**
 * Fills an empty folder with the starter project. What depends on the look, such as tokens and
 * fonts, isn't in the starter: `applyLook` writes it, here and later, so there's only one source.
 */
export async function create(folder: string, name: string): Promise<void> {
  await mkdir(folder, { recursive: true })
  if ((await readdir(folder)).some((entry) => !NOT_IN_THE_WAY.has(entry))) throw new Error(`${folder} isn't empty. Choose an empty folder for the new project.`)
  await cp(STARTER, folder, { recursive: true, filter: (path) => !NEVER_COPIED.has(relative(STARTER, path)) })
  // npm leaves files called .gitignore out of packages, so the starter has it under another name.
  await rename(join(folder, 'gitignore'), join(folder, '.gitignore'))
  const title = name.replace(/\s+/g, ' ').trim()
  const packageName = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'my-site'
  for (const file of ['package.json', 'package-lock.json']) {
    const path = join(folder, file)
    await writeFile(path, (await readFile(path, 'utf8')).replaceAll('"name": "my-site"', `"name": "${packageName}"`))
  }
  const readme = join(folder, 'README.md')
  await writeFile(readme, (await readFile(readme, 'utf8')).replace('# My site', () => `# ${title}`))
  await applyLook(folder, plainLook(title))
}
