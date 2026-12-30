import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { create } from '../src/create.ts'
import { websiteBlueprint } from '../src/index.ts'
import { STARTER } from '../src/starter.ts'
import { newProject } from './project.ts'

const PACKAGE = join(import.meta.dirname, '..')
const read = (folder: string, name: string) => readFileSync(join(folder, name), 'utf8')

test('a new project is complete and has its own name', async (t) => {
  const folder = await newProject(t, {}, 'Two & Two — $& Habits')
  for (const name of ['.gitignore', 'AGENTS.md', 'README.md', 'package-lock.json', 'src/ui/tokens.css', 'studio/design/tokens.json', 'src/app/icon.svg']) assert.ok(existsSync(join(folder, name)), name)
  for (const name of ['gitignore', 'node_modules', '.next', 'data']) assert.ok(!existsSync(join(folder, name)), name)
  assert.match(read(folder, 'README.md'), /^# Two & Two — \$& Habits\n/)
  const [manifest, lock] = ['package.json', 'package-lock.json'].map((name) => JSON.parse(read(folder, name)))
  assert.deepEqual([manifest.name, lock.name, lock.packages[''].name], ['two-two-habits', 'two-two-habits', 'two-two-habits'])
  assert.equal(JSON.parse(read(folder, 'src/ui/brand.json')).name, 'Two & Two — $& Habits')
  assert.match(read(folder, '.gitignore'), /node_modules[^]*data[^]*^\.env\*$/m)
})

test('a name without Latin letters works too', async (t) => {
  const folder = await newProject(t, {}, 'Привычки')
  assert.equal(JSON.parse(read(folder, 'package.json')).name, 'my-site')
  assert.match(read(folder, 'README.md'), /^# Привычки\n/)
})

test('leftovers of work on the starter are never copied', async (t) => {
  const copy = tempFolder(t)
  execFileSync('cp', ['-R', `${PACKAGE}/src`, `${PACKAGE}/fonts`, `${PACKAGE}/look`, `${PACKAGE}/starter`, `${PACKAGE}/package.json`, copy])
  for (const name of ['node_modules', '.next', 'data']) mkdirSync(join(copy, 'starter', name))
  writeFileSync(join(copy, 'starter/data/site.db'), 'private')
  symlinkSync(join(PACKAGE, '../../node_modules'), join(copy, 'node_modules'))
  const target = join(copy, 'site')
  execFileSync(process.execPath, ['--input-type=module', '-e', `import { create } from ${JSON.stringify(join(copy, 'src/create.ts'))}; await create(${JSON.stringify(target)}, 'x')`])
  assert.deepEqual(['node_modules', '.next', 'data'].filter((name) => existsSync(join(target, name))), [])
})

test('versions are exact, and the lock file only knows the public registry', () => {
  const { dependencies, devDependencies, scripts } = JSON.parse(read(STARTER, 'package.json'))
  for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) assert.match(String(version), /^\d+\.\d+\.\d+$/, name)
  assert.ok(!Object.keys(scripts).some((name) => /^(pre|post)?install$|^prepare$/.test(name)))
  const { packages } = JSON.parse(read(STARTER, 'package-lock.json'))
  const withScripts = []
  for (const [name, entry] of Object.entries<any>(packages).filter(([name]) => name)) {
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//, name)
    assert.ok(entry.integrity, name)
    if (entry.hasInstallScript) withScripts.push([name, entry.optional ?? false])
  }
  // Works without it: only for file events on macOS, and the package brings a finished build.
  assert.deepEqual(withScripts.filter(([, optional]) => !optional), [])
})

test('npm would publish everything that a new project needs', () => {
  const [{ files }] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', '--offline'], { cwd: PACKAGE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  const packed = new Set(files.map(({ path }: { path: string }) => path))
  const needed = (folder: string): string[] => readdirSync(join(PACKAGE, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name !== '.DS_Store')
    .map((entry) => join(entry.parentPath, entry.name).slice(PACKAGE.length + 1))
    .filter((path) => !/\/(node_modules|\.next|data)\//.test(path))
  assert.deepEqual(['starter', 'fonts', 'look', 'guides', 'src'].flatMap(needed).filter((path) => !packed.has(path)), [])
  assert.deepEqual([...packed].filter((path) => /node_modules|\.next/.test(String(path))), [])
})

test('says how to use every shared component, and the checks know the same ones', async (t) => {
  const { components, rules, fonts } = websiteBlueprint({ home: tempFolder(t) })
  const folder = await newProject(t)
  const found = await components(folder)
  const { SHARED_COMPONENTS } = await import(join(STARTER, 'checks/shared-components.ts').replaceAll('%', '%25')) as { SHARED_COMPONENTS: string[] }
  assert.deepEqual(found.map(({ name }) => name), SHARED_COMPONENTS)
  assert.deepEqual(found.filter(({ use }) => use.length < 20 || use.length > 700), [])
  assert.match(found.find(({ name }) => name === 'Button')!.use, /^`<Button kind="secondary"/)
  assert.match(rules, /^# Rules for this website/)
  assert.ok(fonts.every(({ use }) => use.length > 20))
})

test('reads no component through a link', async (t) => {
  const folder = await newProject(t)
  const outside = tempFolder(t)
  writeFileSync(join(outside, 'secret.tsx'), '/** The secret. */\nexport function Button() {}')
  rmSync(join(folder, 'src/ui/button.tsx'))
  symlinkSync(join(outside, 'secret.tsx'), join(folder, 'src/ui/button.tsx'))
  const { components } = websiteBlueprint({ home: outside })
  assert.equal((await components(folder)).find(({ name }) => name === 'Button')!.use, '')
  rmSync(join(folder, 'src/ui'), { recursive: true })
  symlinkSync(outside, join(folder, 'src/ui'))
  await assert.rejects(components(folder), /is a link/)
})

test('a folder that is already in use is left alone', async (t) => {
  const folder = tempFolder(t)
  writeFileSync(join(folder, 'README.md'), 'mine')
  await assert.rejects(create(folder, 'x'), /isn't empty/)
  assert.equal(read(folder, 'README.md'), 'mine')
  rmSync(join(folder, 'README.md'))
  mkdirSync(join(folder, '.studio'))
  await create(folder, 'x')
  assert.ok(existsSync(join(folder, '.studio')))
})
