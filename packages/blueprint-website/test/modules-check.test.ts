import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, newProject } from './project.ts'

const ARCHITECTURE = `modules:
  - { name: habits, purpose: Habits, uses: [] }
  - { name: week, purpose: The week, uses: [habits] }
`
const HABITS = {
  'studio/architecture.yaml': ARCHITECTURE,
  'src/features/habits/index.ts': "export { listHabits } from './habits'\n",
  'src/features/habits/habits.ts': "import { rows } from '@/database'\nexport const listHabits = () => rows('SELECT 1')\n",
}

/** Checks a project with these files and compares every line it prints. */
async function expectLines(t: Parameters<typeof newProject>[0], files: Record<string, string>, expected: [place: string, text: RegExp][]) {
  const { code, lines } = await check(await newProject(t, { ...HABITS, ...files }), 'modules')
  assert.equal(code, 1)
  const missing = expected.filter(([place, text]) => !lines.some((line) => line.startsWith(`${place} `) && text.test(line)))
  assert.deepEqual(missing, [], lines.join('\n'))
  assert.equal(lines.length, expected.length, lines.join('\n'))
}

test('a new project and one with features that follow the rules have no problems', async (t) => {
  for (const files of [{}, {
    ...HABITS,
    'src/features/week/index.ts': "import { listHabits } from '@/features/habits'\nimport { Card } from '@/ui'\nexport const week = [listHabits, Card]\n",
    'src/app/week/page.tsx': "import { week } from '@/features/week'\nexport default () => String(week)\n",
  }]) {
    assert.deepEqual(await check(await newProject(t, files), 'modules'), { code: 0, lines: ['modules: no problems'] })
  }
})

test('a feature uses only what the architecture allows, and only what is exported', async (t) => {
  await expectLines(t, {
    'src/features/habits/bad.ts': "import { week } from '@/features/week'\nimport { site } from '@/app/site'\nexport const bad = [week, site]\n",
    'src/features/week/index.ts': "\nimport { listHabits } from '@/features/habits/habits'\nexport { listHabits } from '../habits'\nexport const week = listHabits\n",
    'src/app/page.tsx': "import { listHabits } from '@/features/habits/habits'\nexport default () => String(listHabits)\n",
  }, [
    ['src/features/habits/bad.ts:1', /"habits" may not use "week".*Let the page in src\/app get the data/],
    ['src/features/habits/bad.ts:2', /can't import from src\/app.*export it from src\/features\/habits\/index\.ts/],
    ['src/features/week/index.ts:2', /Reaches into "habits".*Import from '@\/features\/habits'/],
    ['src/features/week/index.ts:3', /Reaches into "habits" with '\.\.\/habits'/],
    ['src/app/page.tsx:1', /Reaches into "habits"/],
  ])
})

test('pages leave the database to features, and shared components know nothing about either', async (t) => {
  await expectLines(t, {
    'src/app/page.tsx': "import { rows } from '@/database'\nimport { Card } from '@/ui/card'\nexport default () => [rows, Card].join()\n",
    'src/ui/chart.tsx': "import { listHabits } from '@/features/habits'\nimport { rows } from '@/database'\nexport const Chart = () => [listHabits, rows].join()\n",
  }, [
    ['src/app/page.tsx:1', /Pages don't use the database directly/],
    ['src/app/page.tsx:2', /Import shared components from '@\/ui'/],
    ['src/ui/chart.tsx:1', /src\/ui knows nothing about the rest of the site/],
    ['src/ui/chart.tsx:2', /take what it shows as props/],
  ])
})

test('every feature is planned, has an index and lies in a folder', async (t) => {
  await expectLines(t, {
    'src/features/shop/cart.ts': 'export const cart = 1\n',
    'src/features/loose.ts': 'export const loose = 1\n',
  }, [
    ['src/features/shop/cart.ts:1', /"shop" isn't in studio\/architecture\.yaml/],
    ['src/features/shop/cart.ts:1', /src\/features\/shop\/index\.ts is missing/],
    ['src/features/loose.ts:1', /Lies outside of a feature/],
  ])
})

test('nothing that runs in the browser reaches the database, except through a server action', async (t) => {
  await expectLines(t, {
    'src/features/habits/actions.ts': "'use server'\nimport { listHabits } from './habits'\nexport const refresh = async () => { listHabits() }\n",
    'src/features/habits/good.tsx': "'use client'\nimport type { Row } from './habits'\nimport { refresh } from './actions'\nexport const Good = (row: Row) => String([refresh, row])\n",
    'src/features/habits/bad.tsx': "'use client'\n\nimport { listHabits } from './more'\nexport const Bad = () => String(listHabits)\n",
    'src/features/habits/more.ts': "export { listHabits } from './habits'\n",
  }, [['src/features/habits/bad.tsx:3', /runs in the browser, and '\.\/more' leads to the database\. Get the data in a server component/]])
})

test('files that import each other are named in order, and types do not count', async (t) => {
  const folder = await newProject(t, {
    'src/features/habits/a.ts': "import { b } from './b'\nexport const a = () => b\n",
    'src/features/habits/b.ts': "import { c } from './c'\nexport const b = () => c\n",
    'src/features/habits/c.ts': "import type { D } from './d'\nimport { a } from './a'\nexport const c = (d: D) => [a, d]\n",
    'src/features/habits/d.ts': "import { c } from './c'\nexport type D = typeof c\n",
  })
  const { code, lines } = await check(folder, 'circles')
  assert.equal(code, 1)
  assert.equal(lines.length, 1, lines.join('\n'))
  assert.match(lines[0]!, /^src\/features\/habits\/c\.ts:2 Imports in a circle: src\/features\/habits\/a\.ts → .*b\.ts → .*c\.ts → .*a\.ts\. Move what they share/)
  assert.deepEqual((await check(await newProject(t, HABITS), 'circles')).lines, ['circles: no problems'])
})
