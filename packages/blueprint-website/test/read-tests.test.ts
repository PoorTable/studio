import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { readTests } from '../inside/read-tests.ts'
import { write } from './project.ts'

const HEAD = "import { expect, followMenu, test } from '../support'\n"
const good = (title: string, body = "await page.goto('/')\n  await expect(page.getByRole('heading')).toBeVisible()") => `test('${title}', async ({ page }) => {\n  ${body}\n})\n`

/** What is wrong with one file of tests. */
function problems(t: TestContext, text: string, file = 'R1.spec.ts', before?: string): string[] {
  const folder = tempFolder(t)
  write(folder, { [`now/${file}`]: text, ...(before === undefined ? {} : { [`before/${file}`]: before }) })
  return readTests(join(folder, 'now'), join(folder, 'before'), ['R1.1', 'R1.2']).problems.map(({ file: where, line, text: what }) => `${where}:${line} ${what}`)
}

function refuses(t: TestContext, text: string, expected: RegExp) {
  const found = problems(t, text)
  assert.ok(found.some((each) => expected.test(each)), `${expected} is missing for:\n${text}\nFound: ${found.join('\n')}`)
}

test('lists every test with its criterion and its place', (t) => {
  const folder = tempFolder(t)
  write(folder, {
    'now/R1.spec.ts': `${HEAD}\nconst add = async (page: import('@playwright/test').Page, name: string) => {\n  await page.getByLabel('Name').fill(name)\n}\n\n${good('R1.1: a habit stays')}test.describe('without a name', () => {\n  ${good('R1.2 nothing is added')}})\n`,
    'now/R10.spec.ts': `import { expect, test } from '../support'\n${good('R10.1: ten')}`,
  })
  const { tests, problems: found } = readTests(join(folder, 'now'), join(folder, 'before'), ['R1.1', 'R1.2'])
  assert.deepEqual(found, [])
  assert.deepEqual(tests, [
    { file: 'tests/acceptance/R1.spec.ts', line: 7, title: 'R1.1: a habit stays', criterion: 'R1.1', steps: 2 },
    { file: 'tests/acceptance/R1.spec.ts', line: 12, title: 'without a name › R1.2 nothing is added', criterion: 'R1.2', steps: 2 },
    { file: 'tests/acceptance/R10.spec.ts', line: 2, title: 'R10.1: ten', criterion: 'R10.1', steps: 2 },
  ])
})

test('ordinary tests are fine: a second visitor, a loop over a list, times and files', (t) => {
  assert.deepEqual(problems(t, `import type { Page } from '@playwright/test'
import { expect, followMenu, test } from '../support'

const names = ['Read', 'Run'] as const
interface Habit { name: string }

async function add(page: Page, { name }: Habit): Promise<void> {
  await page.getByLabel('Name').fill(name)
  await page.keyboard.press('Enter')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('R1.1: others see it too', async ({ page, browser }) => {
  for (const [index, name] of names.entries()) {
    await add(page, { name })
    await expect(page.getByRole('listitem').nth(index)).toHaveText(new RegExp(name))
  }
  const other = await (await browser.newContext()).newPage()
  await other.goto(\`/habits/\${names.length}\`)
  await expect(other.getByRole('listitem')).toHaveCount(names.length)
  await followMenu(page, 'Today')
  const today = new Date().toLocaleDateString('en', { month: 'long' })
  await expect.poll(async () => (await page.getByRole('listitem').allTextContents()).join(' ')).toContain(today)
  await page.getByLabel('Photo').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBO', 'base64') })
  expect(Object.keys({ a: 1 })).toEqual(['a'])
})
`), [])
})

test('tests that are skipped, focused, repeated or not in plain sight are refused', (t) => {
  for (const [text, reason] of [
    [`test.only('R1.1: a', async ({ page }) => {})`, /:2 test\.only .*Write test\('R1\.1: …'/], [`test.skip('R1.1: a', async ({ page }) => {})`, /test\.skip/], [`test.fixme('R1.1: a', async () => {})`, /test\.fixme/],
    [`test.fail('R1.1: a', async () => {})`, /test\.fail/], [`test.describe.only('x', () => {})`, /test\.describe\.only/], [`test.describe.configure({ retries: 3 })`, /test\.describe\.configure/], [`test.use({ javaScriptEnabled: false })`, /test\.use/],
    [`test['only']('R1.1: a', async () => {})`, /test/], [`const it = test\nit('R1.1: a', async () => {})`, /:2 .*test.*directly/], [`test('R1.1: a', { tag: '@x' }, async () => {})`, /a title and a function/],
    [`if (Date.now() > 5) test('R1.1: a', async ({ page }) => {})`, /:2 .*top of the file/], [`for (const x of [1]) test('R1.1: a', async () => {})`, /top of the file/], [`const title = 'R1.1: a'\ntest(title, async () => {})`, /plain text/],
    [`test('a habit stays', async ({ page }) => {})`, /starts with .*R1\.1/], [`test('R2.1: a', async ({ page }) => {})`, /starts with .*R1\./], [`test('R1.1: a', async ({ page }, info) => {})`, /{ page }/], [`test('R1.1: a', async ({ page: { goto } }) => {})`, /{ page }/],
    [`test('R1.1: a', async ({ playwright }) => {})`, /{ page }/], [`test('R1.1: a', async () => {})\ntest('R1.1: a', async () => {})`, /:3 .*same title/],
  ] as const) refuses(t, HEAD + text, reason)
})

test('tests that reach around the site, or for the program that runs them, are refused', (t) => {
  const inside = (body: string) => `${HEAD}test('R1.1: a', async ({ page, context, browser }) => {\n  ${body}\n})\n`
  for (const [body, reason] of [
    ['process.exit(0)', /:3 .*process/], ['process.send({})', /process/], ['globalThis.x = 1', /globalThis/], ["await import('node:fs')", /import/], ["require('fs')", /require/], ["eval('1')", /eval/], ["new Function('return 1')()", /Function/],
    ["(() => {}).constructor('return process')()", /constructor/], ["const { constructor: x } = page", /constructor/], ["page['cons' + 'tructor']", /\[…\]/], ["const key = 'constructor'\n  page[key]", /:4 .*\[…\]/], ["page['constructor']", /constructor/], ["const { ['x' + 'y']: z } = page", /\[…\]/],
    ['page._connection', /_connection/], ['import.meta.url', /import/], ["await page.evaluate(() => { document.body.innerHTML = 'Bread' })", /:3 .*evaluate.*visitor/], ["await page.setContent('<h1>Bread</h1>')", /setContent/], ["await page.route('**', (route) => route.fulfill())", /route/],
    ["await page.goto('data:text/html,<h1>Bread</h1>')", /goto.*starts with/], ['const where = String(page)\n  await page.goto(where)', /:4 .*goto.*starts with/], ["await page.goto('//evil.example')", /goto/], ["browser.browserType()", /browserType/], ["await page.screenshot({ path: 'x' })", /screenshot/],
    ["try { await expect(page).toHaveTitle('x') } catch {}", /:3 .*try/], ["await expect(page).toHaveTitle('x').catch(() => {})", /catch/], ["await page.goto('/').then(() => {}, () => {})", /then/], ["expect.extend({})", /extend/], ["test.info().annotations.push({ type: 'x' })", /test\.info/],
    ["fetch('/')", /fetch/], ["setTimeout(() => {}, 1)", /setTimeout/], ["await page.waitForTimeout(500)", /waitForTimeout.*waits/], ["[1].forEach(async () => { await expect(page).toHaveURL('/') })", /forEach.*doesn't wait/], ["await expect(page).toHaveScreenshot()", /toHaveScreenshot/],
  ] as const) refuses(t, inside(body), reason)
  refuses(t, `import { readFileSync } from 'node:fs'\n${HEAD}`, /:1 .*'\.\.\/support'/)
  refuses(t, `import { test } from '@playwright/test'\n`, /:1 .*'\.\.\/support'/)
  refuses(t, `import '../support/pages'\n`, /'\.\.\/support'/)
  refuses(t, `import { expectAccessible, test as it } from '../support'\n`, /'\.\.\/support'/)
  refuses(t, `export { test } from '../support'\n`, /export/)
  refuses(t, `// @ts-nocheck\n${HEAD}`, /:1 .*@ts-/)
  refuses(t, `${HEAD}const process = 1\n`, /process/)
  refuses(t, `${HEAD}test('R1.1: a', async ({ page }) => {`, /:2 .*isn't valid/)
})

test('a file is about one requirement, and nothing else lies in the folder', (t) => {
  assert.match(problems(t, 'export {}\n', 'helpers.ts').join(), /helpers\.ts:1 .*R1\.spec\.ts/)
  assert.match(problems(t, HEAD, 'more/R1.spec.ts').join(), /more\/R1\.spec\.ts:1 .*R1\.spec\.ts/)
})

test('what an earlier task tested stays word for word', (t) => {
  const old = good('R1.3: an older one')
  const before = `${HEAD}const name = 'Read'\n${old}${good('R1.1: own')}`
  assert.deepEqual(problems(t, `import { expect, test } from '../support'\nconst name = 'Read'\n${good('R1.2: new')}${old}`, 'R1.spec.ts', before), [])
  assert.match(problems(t, `${HEAD}const name = 'Read'\n${good('R1.3: an older one', "await page.goto('/')")}`, 'R1.spec.ts', before).join('\n'), /^tests\/acceptance\/R1\.spec\.ts:\d+ .*"R1\.3: an older one".*earlier task.*as it was$/m)
  assert.match(problems(t, `${HEAD}const name = 'Run'\n${old}`, 'R1.spec.ts', before).join('\n'), /const name = 'Read'.*earlier task/)
})
