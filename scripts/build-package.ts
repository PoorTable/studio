// Builds the npm package into the folder `build/package`: node scripts/build-package.ts [--name NAME] [--version VERSION]
//
// Node doesn't run TypeScript inside `node_modules`, so the package holds JavaScript. Studio's parts
// stay packages of their own, bundled with it, so every file finds the others where it does here.
//
// Without a name, npm refuses to publish the result.
import { existsSync } from 'node:fs'
import { cp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { compileInto, ROOT, writeJson } from './compile.ts'

const TARGET = join(ROOT, 'build/package')
const DOCUMENTS = ['LICENSE', 'NOTICE', 'README.md', 'CHANGELOG.md', 'SECURITY.md', 'docs/linux.md', 'docs/try-cloud-agents.md', 'docs/pictures']

const { values: { name, version } } = parseArgs({ options: { name: { type: 'string' }, version: { type: 'string', default: '0.1.0' } } })

await rm(TARGET, { recursive: true, force: true })
const { parts, outside } = await compileInto(join(TARGET, 'node_modules'), version, ['app'])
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
  dependencies: { ...outside, ...Object.fromEntries(parts.map((part) => [part, version])) },
  bundleDependencies: parts,
})
console.log(`The package is in ${TARGET}`)
