// Turns Studio's parts into JavaScript, for the npm package and for the app.
import { execFileSync } from 'node:child_process'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

interface Manifest { name: string; version: string; exports?: unknown; dependencies?: Record<string, string> }

export const ROOT = join(import.meta.dirname, '..')
/** Folders that only developers need. */
const LEFT_OUT = new Set(['demo', 'icon', 'node_modules', 'package.json', 'sample', 'src', 'test'])

export const writeJson = (path: string, value: unknown) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`)

/**
 * Puts each part into `modules`, where every file finds the others as it does here. `outside` lists
 * the packages of others that they need.
 */
export async function compileInto(modules: string, version: string, without: string[] = []): Promise<{ parts: string[]; outside: Record<string, string> }> {
  const compiled = join(ROOT, 'build/compiled')
  await rm(compiled, { recursive: true, force: true })
  execFileSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'scripts/package.tsconfig.json'], { cwd: ROOT, stdio: 'inherit' })

  const outside: Record<string, string> = {}
  const parts: string[] = []
  for (const part of await readdir(join(ROOT, 'packages'))) {
    if (without.includes(part)) continue
    const from = join(ROOT, 'packages', part)
    const manifest = JSON.parse(await readFile(join(from, 'package.json'), 'utf8')) as Manifest
    const to = join(modules, manifest.name)
    await mkdir(to, { recursive: true })
    for (const entry of await readdir(from)) {
      if (!LEFT_OUT.has(entry)) await cp(join(from, entry), join(to, entry), { recursive: true })
    }
    // Plain JavaScript in `src` isn't compiled.
    await cp(join(from, 'src'), join(to, 'src'), { recursive: true, filter: (path) => !/\.c?ts$/.test(path) })
    await cp(join(compiled, part), to, { recursive: true })
    await writeJson(join(to, 'package.json'), {
      name: manifest.name, version, license: 'Apache-2.0', type: 'module',
      ...(manifest.exports ? { exports: JSON.parse(JSON.stringify(manifest.exports).replaceAll(/\.ts"/g, '.js"')) } : {}),
    })
    parts.push(manifest.name)
    for (const [dependency, wanted] of Object.entries(manifest.dependencies ?? {})) {
      if (!dependency.startsWith('@studio/')) outside[dependency] = wanted
    }
  }
  await rm(compiled, { recursive: true })
  return { parts, outside }
}
