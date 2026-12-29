import type { RunningSite } from '@studio/project'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { websiteBlueprint } from '../src/index.ts'
import { bakeryLook } from './looks.ts'
import { methodsThatReachPlaywright } from './playwright-types.ts'
import { write } from './project.ts'

const PACKAGE = join(import.meta.dirname, '..')
const skip = process.env.STUDIO_SLOW !== '1' && 'STUDIO_SLOW=1 runs it. It needs the internet, 1 GB of disk and a few minutes.'

test('a project from the first file to the finished site', { skip, timeout: 15 * 60_000 }, async (t) => {
  // Not in the temp folder: on macOS, Next.js keeps a processor busy when it watches files there from inside the limits.
  // Not below a node_modules folder either, where Node runs no TypeScript.
  const place = mkdtempSync(join(PACKAGE, '.slow-'))
  const sites: RunningSite[] = []
  t.after(async () => {
    await Promise.all(sites.map((site) => site.stop()))
    rmSync(place, { recursive: true, force: true })
  })
  const [folder, home] = [join(place, 'site'), join(place, 'home')]
  mkdirSync(home)
  const blueprint = websiteBlueprint({ home })

  const timed = async <Result>(name: string, work: () => Promise<Result>): Promise<Result> => {
    const start = performance.now()
    try {
      return await work()
    } finally {
      t.diagnostic(`${name}: ${((performance.now() - start) / 1000).toFixed(1)} s`)
    }
  }
  /** What a check prints, and whether the project passes it. */
  const check = (name: string) => timed(name, () => new Promise<{ passed: boolean; output: string }>((resolve) => {
    execFile('npm', ['run', '--silent', name], { cwd: folder, maxBuffer: 1e8 }, (error, output, errors) => resolve({ passed: !error, output: output + errors }))
  }))
  const passes = async (name: string) => {
    const { passed, output } = await check(name)
    assert.ok(passed, `${name}:\n${output}`)
  }
  /** The check fails and prints these lines. */
  const says = async (name: string, ...expected: RegExp[]) => {
    const { passed, output } = await check(name)
    assert.ok(!passed, `${name} should have failed:\n${output}`)
    for (const line of expected) assert.match(output, line, name)
  }

  const serve = async (mode: 'dev' | 'built') => {
    const site = await timed(`serve, ${mode}`, () => blueprint.serve(folder, mode))
    sites.push(site)
    return site
  }

  await timed('create', () => blueprint.create(folder, 'Two & Two'))
  execFileSync('git', ['init', '--quiet'], { cwd: folder })
  await timed('install', () => blueprint.install(folder))
  execFileSync('npx', ['playwright', 'install', 'chromium-headless-shell'], { cwd: folder, stdio: 'ignore' })
  t.diagnostic(`size: ${execFileSync('du', ['-sm', folder], { encoding: 'utf8' }).split('\t')[0]} MB`)

  assert.deepEqual(methodsThatReachPlaywright(join(folder, 'node_modules/playwright-core/types/types.d.ts')), [], 'tests may take these apart')

  // An empty site passes everything, and so does one that uses every component.
  await passes('check')
  rmSync(join(folder, 'tests/appearance'), { recursive: true })
  cpSync(join(PACKAGE, 'sample'), folder, { recursive: true })
  for (const name of ['code', 'modules', 'design', 'unit', 'acceptance', 'accessibility', 'appearance']) await passes(`check:${name}`)

  const built = await serve('built')
  const answer = await fetch(built.url)
  assert.match(await answer.text(), /No habits yet/)
  assert.match(answer.headers.get('content-security-policy')!, /frame-ancestors http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*/)
  await built.stop()

  const dev = await serve('dev')
  assert.match(await (await fetch(dev.url)).text(), /Made at home\./)
  write(folder, { 'src/app/site.ts': readFileSync(join(folder, 'src/app/site.ts'), 'utf8').replace('Made at home.', 'Made in the kitchen.') })
  await timed('a change shows', async () => {
    while (!(await (await fetch(dev.url)).text()).includes('Made in the kitchen.')) await wait(100, undefined, { signal: t.signal })
  })
  await dev.stop()

  // The pictures of this site show the old line, so this one fails without any help.
  await says('check:appearance', /tests\/appearance\.spec\.ts:\d+ \[phone\] "\/ looks as it did" failed: /, /\[wide\] "\/components looks as it did" failed: /)

  write(folder, {
    'src/app/bad/page.tsx': `import { Page } from '@/ui'\n\nexport default function Bad() {\n  return <Page title="Bad"><img src="/icon.svg" /></Page>\n}\n`,
    'src/features/habits/bad.test.ts': `import { expect, test } from 'vitest'\n\ntest('counts', () => {\n  expect(1 + 1).toBe(3)\n})\n`,
    'tests/acceptance/R9.spec.ts': `import { expect, test } from '../support'\n\ntest('R9.1 there is a shop', async ({ page }) => {\n  await page.goto('/')\n  await expect(page.getByRole('heading', { name: 'Shop' })).toBeVisible()\n})\n`,
  })
  await says('check:unit', /^src\/features\/habits\/bad\.test\.ts:4 "counts" failed: .*expected 2 to be 3/m)
  await says('check:acceptance', /^tests\/acceptance\/R9\.spec\.ts:5 \[phone\] "R9\.1 there is a shop" failed: /m)
  // The second page has no fixed address, so only an acceptance test gets there.
  write(folder, {
    'src/app/one/[id]/page.tsx': `import { Page } from '@/ui'\n\nexport default function One() {\n  return <Page title="One"><img src="/logo.svg" /></Page>\n}\n`,
    'tests/acceptance/R9.spec.ts': `import { expect, test } from '../support'\n\ntest('R9.1 there is one', async ({ page }) => {\n  await page.goto('/one/1')\n  await expect(page.getByRole('heading', { name: 'One' })).toBeVisible()\n})\n`,
  })
  await says('check:accessibility', /^src\/app\/bad\/page\.tsx:1 \[phone\] .*\(image-alt\)/m, /R9\.1 there is one.*\(image-alt\).*logo\.svg/)
  write(folder, {
    'src/app/one/actions.ts': `'use server'\n\nimport type { FormState } from '@/ui'\n\nexport async function save(): Promise<FormState> {\n  return { errors: {}, message: 'Saved.' }\n}\n`,
    'src/app/one/[id]/page.tsx': `import { Form, Page, TextField } from '@/ui'\nimport { save } from '../actions'\n\nexport default function One() {\n  return <Page title="One"><Form action={save} submit="Save"><TextField name="name" label="Name" /></Form></Page>\n}\n`,
    'tests/acceptance/R9.spec.ts': `import { expect, test } from '../support'

test('R9.1 a form without errors has worked', async ({ page }) => {
  await page.goto('/one/1')
  await page.getByLabel('Name').fill('Ada')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveValue('')
})

test('R9.2 the keyboard gets past the menu', async ({ page }) => {
  await page.goto('/one/1')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Name')).toBeFocused()
})
`,
  })
  await passes('check:acceptance')

  write(folder, { 'src/features/habits/bad.ts': `/* eslint-disable */\nconst unused = 1\nexport const wrong: number = 'one'\n` })
  await says('check:code', /^src\/features\/habits\/bad\.ts:3 Type 'string' is not assignable to type 'number'\. \(TypeScript 2322\)$/m, /^src\/features\/habits\/bad\.ts:2 'unused' .*no-unused-vars\)$/m)
  await assert.rejects(blueprint.serve(folder, 'built'), /bad\.ts/)

  for (const name of ['src/app/bad', 'src/app/one', 'src/features/habits/bad.ts', 'src/features/habits/bad.test.ts']) rmSync(join(folder, name), { recursive: true })
  const paths = await blueprint.addLookPages(folder, bakeryLook)
  const looks = await serve('built')
  for (const [index, path] of paths.entries()) {
    const page = await fetch(looks.url + path)
    assert.equal(page.status, 200)
    assert.match(await page.text(), new RegExp(`data-look="${index + 1}"[^]*Sourdough from a stone oven`))
  }
})
