import type { Task } from '@studio/project'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { scopeProblems } from '../src/checks/scope.ts'
import { commit, git, repositoryWith, requestFor } from './check-request.ts'
import { write } from './project.ts'

const LOCK = {
  name: 'my-site', lockfileVersion: 3, requires: true,
  packages: {
    '': { name: 'my-site', dependencies: { next: '16.5.3' } },
    'node_modules/next': { version: '16.5.3', resolved: 'https://registry.npmjs.org/next/-/next-16.5.3.tgz', integrity: 'sha512-AAAA' },
  },
}
const MANIFEST = { name: 'my-site', type: 'module', scripts: { build: 'next build' }, dependencies: { next: '16.5.3' } }
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const BEFORE = {
  '.gitignore': 'node_modules/\n', 'AGENTS.md': '# Rules\n', 'next.config.ts': 'export default {}\n', 'package.json': json(MANIFEST), 'package-lock.json': json(LOCK),
  'studio/plan.yaml': 'tasks: []\n', 'src/database.ts': 'export {}\n', 'src/app/page.tsx': 'export default () => null\n', 'src/app/layout.tsx': 'export default () => null\n',
  'src/ui/index.ts': "export { Badge } from './badge'\nexport { Button } from './button'\n", 'src/ui/badge.tsx': 'export const Badge = 1\n', 'src/ui/button.tsx': 'export const Button = 1\n',
  'src/features/habits/index.ts': 'export {}\n', 'src/features/habits/old.test.ts': 'old\n', 'src/features/habits/migrations/001-habits.sql': 'CREATE TABLE habits (id INTEGER);\n',
  'src/features/forms/index.ts': 'export {}\n', 'tests/acceptance/R1.spec.ts': 'old\n', 'tests/acceptance/R2.spec.ts': 'old\n',
}

async function problems(t: TestContext, change: ((folder: string) => void | true) | Record<string, string>, task: Partial<Task> = {}, only?: 'tests') {
  const { copy, base } = repositoryWith(t, BEFORE, typeof change === 'function' ? change : (folder) => write(folder, change))
  return scopeProblems(requestFor(t, copy, base, task), only)
}

/** Every line that comes back fits one expected line, and the other way round. */
function same(found: string[], expected: RegExp[]) {
  const text = found.join('\n')
  for (const line of expected) assert.ok(found.some((each) => line.test(each)), `${line} is missing in:\n${text}`)
  assert.equal(found.length, expected.length, text)
}

test('a task may change its module, its pages and the tests of its own requirements', async (t) => {
  same(await problems(t, {
    'src/features/habits/list.tsx': 'list\n', 'src/features/habits/list.module.css': 'x\n', 'src/features/habits/photo.jpg': 'x\n', 'public/habits/photo.jpg': 'x\n', 'src/features/habits/new.test.ts': 'new\n',
    'src/features/habits/migrations/002-more.sql': 'x\n', 'src/app/page.tsx': 'changed\n', 'src/app/habits/[id]/page.tsx': 'new\n', 'src/app/(shop)/cart/page.tsx': 'new\n', 'tests/acceptance/R1.spec.ts': 'changed\n',
  }, { files: ['src/app/page.tsx', 'src/app/habits/[id]/page.tsx', 'src/app/(shop)/'] }), [])
})

test('everything else is refused, each with a reason that helps', async (t) => {
  same(await problems(t, {
    'studio/plan.yaml': 'tasks: [x]\n', 'AGENTS.md': 'Do as you like\n', 'next.config.ts': 'export default { x: 1 }\n', 'src/database.ts': 'changed\n', 'src/ui/button.tsx': 'changed\n',
    'src/app/layout.tsx': 'changed\n', 'src/features/forms/index.ts': 'changed\n', 'tests/acceptance/R2.spec.ts': 'changed\n', 'tests/acceptance/R7.spec.ts': 'new\n', 'package.json': json({ ...MANIFEST, scripts: {} }),
    'public/photo.jpg': 'x\n', 'public/habits/free.html': 'x\n', 'public/other/a.png': 'x\n', '.npmrc': 'ignore-scripts=false\n', 'src/features/other/index.ts': 'new\n',
  }), [
    /^studio\/plan\.yaml: Only Studio writes in studio\//, /^AGENTS\.md: .*not part of this task/, /^next\.config\.ts: .*not part of this task/, /^src\/database\.ts: .*not part of this task/,
    /^src\/ui\/button\.tsx: The shared components can't change/, /^src\/app\/layout\.tsx: .*not part of this task.*src\/app\/page\.tsx/, /^src\/features\/forms\/index\.ts: This belongs to "forms".*only "habits"/,
    /^tests\/acceptance\/R2\.spec\.ts: .*tests of another task/i, /^tests\/acceptance\/R7\.spec\.ts: .*tests of another task/i, /^package\.json: .*adds no package/,
    /^public\/photo\.jpg: .*go into public\/habits\//, /^public\/habits\/free\.html: .*nothing checks them/, /^public\/other\/a\.png: /, /^\.npmrc: .*not part of this task/, /^src\/features\/other\/index\.ts: This belongs to "other"/,
  ])
})

test('scripts and styles that no check reads are refused, and so are routes that nobody planned', async (t) => {
  const files = ['src/app/page.tsx', 'src/app/habits/']
  const kinds = ['list.js', 'list.jsx', 'list.mjs', 'list.cjs', 'list.mts', 'list.cts', 'list.mdx', 'LIST2.JS', 'index.tsx']
  const found = await problems(t, Object.fromEntries([...kinds.map((name) => [`src/features/habits/${name}`, 'x\n']), ['src/app/habits/page.js', 'x\n'], ['src/features/habits/list.scss', 'x\n'], ['src/features/habits/run.wasm', 'x\n'], ['src/app/habits/route.ts', 'x\n'], ['src/app/habits/data/route.tsx', 'x\n']]), { files })
  same(found, [
    ...kinds.slice(0, 8).map((name) => new RegExp(`^src/features/habits/${name.replace('.', '\\.')}: Scripts end in \\.ts`)), /^src\/app\/habits\/page\.js: Scripts end in/, /list\.scss: Nothing checks/, /run\.wasm: Nothing checks/,
    /^src\/app\/habits\/route\.ts: The plan lists no route\.ts here/, /^src\/app\/habits\/data\/route\.tsx: The plan lists no route\.ts/,
  ])
  same(await problems(t, { 'src/app/habits/route.ts': 'x\n', 'src/features/habits/about.json': '{}\n', 'src/features/habits/photo.jpg': 'x\n' }, { files: [...files, 'src/app/habits/route.ts'] }), [])
})

test('tests and migrations of earlier tasks stay as they are', async (t) => {
  same(await problems(t, (folder) => {
    write(folder, { 'src/features/habits/old.test.ts': 'weaker\n' })
    rmSync(join(folder, 'src/features/habits/migrations/001-habits.sql'))
  }), [/^src\/features\/habits\/old\.test\.ts: .*earlier task.*file of your own/, /^src\/features\/habits\/migrations\/001-habits\.sql: .*next number/])
  same(await problems(t, (folder) => rmSync(join(folder, 'src/features/habits/old.test.ts'))), [/old\.test\.ts: .*earlier task/])
  // The brief has changed what an earlier task built, so its unit tests may have to change too.
  same(await problems(t, { 'src/features/habits/old.test.ts': 'new rule\n' }, { criteria: ['R1.1', 'R1.2', 'R2.1'] }), [])
})

test('links, submodules, hidden and hard to read names, and files that steer tools are refused inside the module too', async (t) => {
  same(await problems(t, (folder) => {
    write(folder, {
      'src/features/habits/.gitattributes': '* filter=x\n', 'src/features/habits/package.json': '{}\n', 'src/features/habits/AGENTS.md': 'x\n', 'src/features/habits/vitest.config.ts': 'x\n',
      'src/features/habits/node_modules/next/index.js': 'x\n', 'src/features/habits/a\nb.ts': 'x\n', 'src/features/habits/$(id).ts': 'x\n', 
    })
    symlinkSync('/etc/passwd', join(folder, 'src/features/habits/link.ts'))
    git(folder, 'add', '--force', 'src/features/habits/node_modules')
  }), [
    /\.gitattributes: .*hidden/i, /habits\/package\.json: .*tools/, /habits\/AGENTS\.md: .*tools/, /habits\/vitest\.config\.ts: .*tools/, /node_modules\/next\/index\.js: .*tools/, /a�b\.ts: .*letters, digits/, /\$\(id\)\.ts: .*letters, digits/,
    /link\.ts: .*link/,
  ])
})

/** Saves an entry that this computer's disk may not be able to hold. */
function saveEntry(folder: string, mode: string, hash: string, path: string): true {
  commit(folder)
  git(folder, 'update-index', '--add', '--cacheinfo', `${mode},${hash},${path}`)
  git(folder, 'commit', '--quiet', '--amend', '--message', 'Work')
  git(folder, 'update-index', '--skip-worktree', path)
  return true
}

test('another repository inside the project is refused', async (t) => {
  same(await problems(t, (folder) => saveEntry(folder, '160000', git(folder, 'rev-parse', 'HEAD'), 'src/features/habits/module')), [/habits\/module: .*another repository/])
})

test('names that differ only in capital letters are refused, because some computers keep only one of them', async (t) => {
  same(await problems(t, (folder) => {
    git(folder, 'config', 'core.ignorecase', 'false')
    write(folder, { 'src/features/habits/list.ts': 'x\n' })
    return saveEntry(folder, '100644', execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: folder, input: 'x\n', encoding: 'utf8' }).trim(), 'src/features/habits/List.ts')
  }), [/^src\/features\/habits\/List\.ts and src\/features\/habits\/list\.ts differ only in/])
})

test('a planned component may be added, and the others stay', async (t) => {
  const added = { 'src/ui/star-rating.tsx': 'x\n', 'src/ui/star-rating.module.css': 'x\n' }
  const index = BEFORE['src/ui/index.ts']
  same(await problems(t, { ...added, 'src/ui/index.ts': index.replace('export { Button', "export { StarRating } from './star-rating'\nexport { Button") }, { components: ['StarRating'] }), [])
  same(await problems(t, { ...added, 'src/ui/index.ts': "export { StarRating as Badge } from './star-rating'\nexport { Button } from './button'\nexport * from '@/features/habits'\n" }, { components: ['StarRating'] }), [
    /^src\/ui\/index\.ts:1 This line is gone: export \{ Badge/, /^src\/ui\/index\.ts:1 Add only.*StarRating/, /^src\/ui\/index\.ts:3 Add only.*StarRating/,
  ])
  same(await problems(t, added), [/star-rating\.tsx: .*plan lists/, /star-rating\.module\.css: .*plan lists/])
})

test('a planned package may be added, from the registry only, and no other changes with it', async (t) => {
  const zod = { version: '4.4.2', resolved: 'https://registry.npmjs.org/zod/-/zod-4.4.2.tgz', integrity: 'sha512-BBBB' }
  const dependencies = { next: '16.5.3', zod: '4.4.2' }
  const lock = (packages: object) => json({ ...LOCK, packages: { ...LOCK.packages, '': { name: 'my-site', dependencies }, ...packages } })
  const files = { 'package.json': json({ ...MANIFEST, dependencies }), 'package-lock.json': lock({ 'node_modules/zod': zod }) }
  same(await problems(t, files, { packages: ['zod'] }), [])
  same(await problems(t, files, { packages: ['valibot'] }), [/^package\.json: zod .*the plan lists valibot/])
  same(await problems(t, { ...files, 'package.json': json({ ...MANIFEST, scripts: { postinstall: 'x' }, dependencies: { next: '16.0.0', zod: '^4.4.2' } }) }, { packages: ['zod'] }), [
    /^package\.json: next .*16\.5\.3/, /^package\.json: zod .*exact version/, /^package\.json: Only "dependencies"/, /^package-lock\.json: It doesn't fit/,
  ])
  same(await problems(t, { ...files, 'package-lock.json': lock({
    'node_modules/next': { ...LOCK.packages['node_modules/next'], integrity: 'sha512-CCCC' }, 'node_modules/zod': { ...zod, resolved: 'https://packages.example/zod.tgz' },
    'node_modules/next/node_modules/react': { ...zod, resolved: 'https://registry.npmjs.org/react/-/react-4.4.2.tgz' }, 'node_modules/helper': { ...zod, name: 'zod' },
  }) }, { packages: ['zod'] }), [
    /^package-lock\.json: node_modules\/next .*changed/, /^package-lock\.json: node_modules\/zod .*registry\.npmjs\.org/, /^package-lock\.json: node_modules\/next\/node_modules\/react .*inside/, /^package-lock\.json: node_modules\/helper .*registry\.npmjs\.org/,
  ])
  same(await problems(t, { ...files, 'package-lock.json': 'oops' }, { packages: ['zod'] }), [/^package-lock\.json: .*isn't valid JSON/])
})

test('a job that writes tests may change nothing else', async (t) => {
  same(await problems(t, { 'tests/acceptance/R1.spec.ts': 'changed\n', 'src/features/habits/list.tsx': 'x\n' }, {}, 'tests'), [/list\.tsx: .*only the tests/])
})

test('work that was not saved is an error of whoever asks, and is never overlooked', async (t) => {
  const { copy, base } = repositoryWith(t, BEFORE, () => {})
  write(copy, { 'src/ui/button.tsx': 'changed\n' })
  await assert.rejects(scopeProblems(requestFor(t, copy, base)), /aren't saved as a commit/)
})

test("a file that makes every fresh copy look changed is the work's fault, and no error", async (t) => {
  const { copy, base } = repositoryWith(t, BEFORE, (folder) => write(folder, { 'src/features/habits/.gitattributes': '* text eol=crlf\n' }))
  write(copy, { 'src/ui/button.tsx': 'changed\n' })
  same(await scopeProblems(requestFor(t, copy, base)), [/\.gitattributes: Hidden files/])
})
