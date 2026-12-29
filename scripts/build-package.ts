// Builds the npm package into the folder `build/package`: node scripts/build-package.ts [--name NAME] [--version VERSION]
//
// Node doesn't run TypeScript inside `node_modules`, so the package holds JavaScript. Studio's parts
// stay packages of their own, bundled with it, so every file finds the others where it does here.
//
// Without a name, npm refuses to publish the result.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

interface Manifest { name: string; version: string; exports?: unknown; dependencies?: Record<string, string> }

const ROOT = join(import.meta.dirname, '..')
const TARGET = join(ROOT, 'build/package')
/** Folders that only developers need. */
const LEFT_OUT = new Set(['demo', 'node_modules', 'package.json', 'sample', 'src', 'test'])
const DOCUMENTS = ['LICENSE', 'NOTICE', 'README.md', 'CHANGELOG.md', 'SECURITY.md', 'docs/linux.md', 'docs/try-cloud-agents.md', 'docs/pictures']

const { values: { name, version } } = parseArgs({ options: { name: { type: 'string' }, version: { type: 'string', default: '0.1.0' } } })

const readManifest = async (folder: string) => JSON.parse(await readFile(join(folder, 'package.json'), 'utf8')) as Manifest
const writeJson = (path: string, value: unknown) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`)

await rm(join(ROOT, 'build'), { recursive: true, force: true })
const compiled = join(ROOT, 'build/compiled')
execFileSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'scripts/package.tsconfig.json'], { cwd: ROOT, stdio: 'inherit' })

const outside: Record<string, string> = {}
const bundled: Record<string, string> = {}
for (const part of await readdir(join(ROOT, 'packages'))) {
  const from = join(ROOT, 'packages', part)
  const manifest = await readManifest(from)
  const to = join(TARGET, 'node_modules', manifest.name)
  await mkdir(to, { recursive: true })
  for (const entry of await readdir(from)) {
    if (!LEFT_OUT.has(entry)) await cp(join(from, entry), join(to, entry), { recursive: true })
  }
  // Plain JavaScript in `src` isn't compiled.
  await cp(join(from, 'src'), join(to, 'src'), { recursive: true, filter: (path) => !path.endsWith('.ts') })
  await cp(join(compiled, part), to, { recursive: true })
  await writeJson(join(to, 'package.json'), {
    name: manifest.name, version, license: 'Apache-2.0', type: 'module',
    ...(manifest.exports ? { exports: JSON.parse(JSON.stringify(manifest.exports).replaceAll(/\.ts"/g, '.js"')) } : {}),
  })
  bundled[manifest.name] = version
  for (const [dependency, wanted] of Object.entries(manifest.dependencies ?? {})) {
    if (!dependency.startsWith('@studio/')) outside[dependency] = wanted
  }
}

await cp(join(ROOT, 'scripts/studio.js'), join(TARGET, 'studio.js'))
for (const document of DOCUMENTS) {
  if (existsSync(join(ROOT, document))) await cp(join(ROOT, document), join(TARGET, document), { recursive: true })
}
await writeJson(join(TARGET, 'package.json'), {
  name: name ?? 'studio-not-named-yet',
  version,
  ...(name ? {} : { private: true }),
  description: 'Turns an idea into a tested website on your own computer, with AI agents that you choose.',
  license: 'Apache-2.0',
  type: 'module',
  bin: { studio: './studio.js' },
  engines: { node: '>=24.5' },
  os: ['darwin', 'linux'],
  dependencies: { ...outside, ...bundled },
  bundleDependencies: Object.keys(bundled),
})
await rm(compiled, { recursive: true })
console.log(`The package is in ${TARGET}`)
