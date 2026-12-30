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
    { file: 'tests/acceptance/R1.spec.ts', line: 7, title: 'R1.1: a habit stays', criterion: 'R1.1', steps: 2, positives: [9] },
    { file: 'tests/acceptance/R1.spec.ts', line: 12, title: 'without a name › R1.2 nothing is added', criterion: 'R1.2', steps: 2, positives: [14] },
    { file: 'tests/acceptance/R10.spec.ts', line: 2, title: 'R10.1: ten', criterion: 'R10.1', steps: 2, positives: [4] },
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
    ["(() => {}).constructor('return process')()", /constructor/], ["const { constructor: x } = page", /constructor/], ["page['cons' + 'tructor']", /\[…\]/], ["const key = 'constructor'\n  page[key]", /:4 .*\[…\]/], ["page['constructor']", /constructor/], ["const { ['x' + 'y']: z } = page", /two things to do with it/], ["const { ['x' + 'y']: z } = { a: 1 }", /\[…\]/],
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

test('what comes from the page is only called and expected, whatever way around it is tried', (t) => {
  const reasons = [
    /two things to do with it/, /can't be followed/, /only for … of/, /Use \w+ directly/, /An expectation needs its end/, /can reach the program/, /go on after a failure/, /Name each part here/, /declare names/, /isn't among/, /Call \w+ right here/,
    /isn't for tests/, /every test runs on a phone/, /Of \w+, tests use only/, /can't be changed/, /already means something/, /A second visitor may/, /give it to a method of a list/, /from the inside/, /changes how the tests run/,
  ]
  const around = (body: string, start = '') => refuses(t, `${HEAD}${start}test('R1.1: a', async ({ page, context, browser }) => {\n  ${body}\n})\n`, new RegExp(reasons.map(({ source }) => source).join('|')))
  for (const body of [
    // The way in that a review found, and others to the same place.
    "const [, inner] = Object.entries(page).find(([name]) => name === 'x')!", 'Object.values(page)', 'Object.keys(page)', 'const copy = { ...page }', 'const list = [...(page as never)]', 'for (const name in page) { name.trim() }', 'for (const each of page as never) { }',
    'const { keyboard } = page', 'const [first] = page as never', "page[0]", '`${page}`', "'' + page", 'String(page)', 'JSON.stringify(page)', 'console.log(page)', 'new Map([[1, page]])', 'new Set([page])', 'Array.from(page as never)', 'Array.of(page)',
    'Object.fromEntries([[1, page]])', "'x'.concat(page as never)", '[1].includes(page as never)', "'x'.replace('x', () => page as never)", 'if (page > (1 as never)) return', "'x' in page",
    // Through a name, a list, an object, a function or a promise.
    'const other = page\n  Object.entries(other)', 'let other\n  other = page\n  Object.entries(other)', 'const box = { page }\n  Object.values(box)', 'const box = { page }\n  Object.entries(box.page)', 'const box = { a: { page } }\n  Object.entries(box.a.page)',
    'const list = [page]\n  Object.entries(list[0]!)', 'const list = [page]\n  for (const each of list) Object.entries(each)', 'const list = [page]\n  list.map((each) => Object.entries(each))', 'const list = []\n  list.push(page)', 'const list = [1]\n  list[0] = page as never',
    'const box = { inner: 1 }\n  box.inner = page as never', 'const box = { page }\n  const { ...rest } = box', 'const [, ...rest] = [1, page]\n  rest.map((each) => Object.entries(each))', 'const give = () => page\n  Object.entries(give())', 'const give = async () => page\n  Object.entries(await give())',
    'const look = (thing: object) => Object.entries(thing)\n  look(page)', 'const look = (...things: object[]) => things.map((each) => Object.entries(each))\n  look(1 as never, page)', 'const look = (thing: object = page) => Object.entries(thing)\n  look()',
    'const box = { look: (thing: object) => Object.entries(thing) }\n  box.look(page)', 'const box = { look(thing: object) { return Object.entries(thing) } }\n  box.look(page)', "const all = await Promise.all([page])\n  Object.entries(all[0]!)", "const wide = page.url() === '/'\n  Object.entries(wide ? page : {})",
    "Object.entries(page.url() && page)", 'Object.entries((1, page))', 'Object.entries(page as unknown as object)', 'Object.entries(page!)', 'const { a = page } = {} as { a?: object }\n  Object.entries(a)', '[1].map(() => page).map((each) => Object.entries(each))', "[1].reduce(() => page as never, 0)",
    // Whatever comes from the page is as closed as the page.
    "Object.entries(page.getByRole('main'))", "Object.entries(page.keyboard)", "Object.entries((await page.goto('/'))!)", "for (const row of await page.getByRole('listitem').all()) Object.entries(row)", "page.on('dialog', (dialog) => { Object.entries(dialog) })", "page.on('dialog', function () { Object.entries(this) })",
    "await page.waitForResponse((response) => Object.entries(response).length > 0)", 'Object.entries(context.pages()[0]!)', "Object.entries(page.on('load', () => {}))", "Object.entries(await page.getByRole('main').click())", 'const { page: other } = { page }\n  Object.entries(other)',
    // Playwright and the tools around a test are as closed.
    'Object.entries(expect)', "Object.entries(expect(page))", 'Object.entries(expect.any(Number))', 'const tool = JSON\n  Object.entries(tool)', 'Object.entries(console)', "Object.entries(Buffer.from('a'))", "Buffer.from(Buffer.from('a') as never)",
    // Functions that somebody else would call with something of theirs.
    'expect(page).toEqual({ asymmetricMatch: (it: object) => Object.entries(it).length > 0 })', "await ({ then: (done: (x: object) => void) => done(page) })", 'const look = { then(done: (x: object) => void) { done(page) } }', 'const box = { get page() { return page } }', 'const box = { set page(x: object) {} }',
    "page.getByRole('button', { name: (() => 1) as never })", 'JSON.parse("{}", (key, it) => it)', 'expect(1).toBe(() => page)', 'const box = { page, ...{ list: [] as object[] } }\n  box.list.push(page)',
    // The program's own tools can't be exchanged.
    'JSON.stringify = (() => 1) as never', "JSON['stringify'] = 1 as never", 'const tool = JSON\n  tool.stringify = 1 as never', 'Object.keys = 1 as never', 'for (Date.now of [1 as never]) { }', '[Date.now] = [1 as never]', '({ a: Date.now } = { a: 1 as never })', 'delete (JSON as { parse?: unknown }).parse', 'expect.soft = 1 as never',
    // What is left of the language.
    'class Box { page = page }', 'const Box = class { it = page }', 'function* give() { yield page }', 'enum Box { a }', 'declare const inner: object', 'const find = page.locator', 'const press = page.getByText\n  press("x")', 'page.locator.call(page, "x")', 'const it = expect\n  it.extend({})',
    "await browser.newContext({ baseURL: 'http://127.0.0.1:1' })", 'const options = { recordVideo: 1 }\n  await browser.newContext(options as never)', 'await browser.newContext({ ...{ storageState: 1 } } as never)', "await context.addCookies([])", 'await page.setViewportSize({ width: 1280, height: 800 })', 'await page.waitForSelector("x")', "page.locator('x').elementHandle()",
    "await expect(expect(page).toHaveTitle('x')).rejects.toThrow()", 'with (page) { url() }', 'const tag = String.raw`${page}`',
    'const look = (undefined: object) => Object.entries(undefined)\n  look(page)', 'const look = (JSON: object) => JSON\n  look(page)', 'const helper = (it: object) => Object.entries(it)\n  helper.call(null, page)',
  ]) around(body)
  // Plain data that is made to hold a function would hide what the function gets.
  const reach = "(shown: any) => shown.evaluate('1')"
  for (const body of [
    `const steps: any[] = []\n  steps.push(${reach})\n  page.on('load', steps[0])`, `const steps: any[] = []\n  steps.unshift(${reach})\n  page.on('load', steps[0])`, `const steps: any = [1].concat((${reach}) as never)\n  page.on('load', steps.at(-1))`,
    `const steps: any = new Array(1).fill(${reach})\n  page.on('load', steps[0])`, `const steps = new Map()\n  steps.set('a', ${reach})\n  page.on('load', steps.get('a'))`, `const steps: any = new Set()\n  steps.add(${reach})\n  for (const each of steps) page.on('load', each)`,
    `const steps: any[] = [1]\n  steps.splice(0, 1, ${reach})\n  page.on('load', steps[0])`, `const steps: any = [1].with(0, (${reach}) as never)\n  page.on('load', steps[0])`, `const step: any = [1].reduce((all: any) => all, ${reach})\n  page.on('load', step)`,
    `const step: any = [1].reduceRight((all: any) => all, (${reach}) as never)\n  page.on('load', step)`, `const steps: any[] = []\n  steps.push([${reach}])\n  page.on('load', steps[0][0])`, `const steps: any[] = []\n  steps.push({ a: ${reach} })\n  page.on('load', steps[0].a)`,
    `const box: any = {}\n  box.step = ${reach}\n  page.on('load', box.step)`, `const box: any = Object.assign({}, { step: ${reach} })\n  page.on('load', box.step)`, `let step: any = 1\n  const set = () => { step = ${reach} }\n  set()\n  page.on('load', step)`,
    `const [step = ${reach}] = [1].slice(1) as any[]\n  page.on('load', step)`, `const { step = ${reach} } = JSON.parse('{}')\n  page.on('load', step)`, `const steps: any = Object.values({ a: ${reach} })\n  page.on('load', steps[0])`, `const steps: any = Object.fromEntries([['a', ${reach}]])\n  page.on('load', steps.a)`,
    `const step: any = [1].map(() => ${reach})\n  page.on('load', step.at(0)!)`, `const step: any = [1].flatMap(() => [${reach}])\n  page.on('load', step[0])`, `const steps: any = Array.from([1], () => ${reach})\n  page.on('load', steps[0])`, `const steps: any = Array.of(${reach})\n  page.on('load', steps[0])`,
    `const steps: any[] = []\n  steps.push(() => 5)\n  await expect.poll(steps[0]).toBe(5)`, `const [step] = await Promise.all([${reach}])\n  page.on('load', step)`, `const step: any = [${reach}].find(Boolean)\n  page.on('load', step)`,
    // Methods of JavaScript itself hold on to what others give them.
    'const box: any = { length: 0, asymmetricMatch: [].push }\n  expect(page).toEqual(box)\n  Object.entries(box[0])', 'const { push } = [] as any\n  const box: any = { length: 0, asymmetricMatch: push }\n  expect(page).toEqual(box)', "const box: any = new Set()\n  box.asymmetricMatch = box.add\n  expect(page).toEqual(box)",
    "const box: any = { length: 0, then: [].push }\n  await box", "const box: any = { length: 0, asymmetricMatch: [][\"push\"] }\n  expect(page).toEqual(box)", 'const box = { page }\n  const { valueOf: give } = box as any', "const box: any = { asymmetricMatch: Array.of }\n  expect(page).toEqual(box)",
    "const box: any = [{ push: 1 }, []]\n  page.on('load', box[1].push)", "let box: any = { push: 1 }\n  box = []\n  page.on('load', box.push)",
  ]) refuses(t, `${HEAD}test('R1.1: a', async ({ page }) => {\n  ${body}\n})\n`, /would keep this function|also a method of lists|can't be followed|Give each name|is a function\. Call it|Use \w+(?:\.\w+)? directly|two things to do|Of Object, tests use only|from the inside|only for … of/)
  around('Object.entries(kept!)', 'let kept: object | undefined\ntest.beforeEach(async ({ page }) => { kept = page })\n')
  around("await test.step('x', async (step) => { step.skip() })")
})

test('tests as models write them are fine', (t) => {
  assert.deepEqual(problems(t, `import type { Locator, Page } from '@playwright/test'
import { expect, followMenu, test } from '../support'

const HABITS = [{ name: 'Read', days: 3 }, { name: 'Run', days: 0 }]
const labels: Record<string, string> = { name: 'Name', note: 'Note' }
const row = (page: Page, name: string): Locator => page.getByRole('main').getByRole('listitem').filter({ hasText: name })
const form = (page: Page) => ({ name: page.getByLabel('Name'), submit: page.getByRole('button', { name: 'Add' }), send: async () => { await page.keyboard.press('Enter') } })
const isoDay = (offset: number) => {
  const day = new Date()
  day.setDate(day.getDate() + offset)
  return day.toISOString().slice(0, 10)
}

async function fillIn(page: Page, values: { name: string; days?: number }, { send = true } = {}) {
  const fields = form(page)
  await fields.name.fill(values.name)
  if (values.days !== undefined) await page.getByLabel('Days').fill(String(values.days))
  if (send) await fields.submit.click()
  return row(page, values.name)
}

async function amounts(list: Locator): Promise<number[]> {
  const texts = await list.allTextContents()
  return texts.map((text) => Number(text.replace(/[^0-9]/g, ''))).filter(Boolean)
}

let visitor: Page
test.beforeEach(async ({ page, browser }) => {
  const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 390, height: 844 } })
  visitor = await context.newPage()
  await page.goto('/')
})

test.describe('the list', () => {
  test('R1.1: shows what was added', async ({ page }) => {
    for (const habit of HABITS) {
      const added = await fillIn(page, habit)
      await expect(added, \`\${habit.name} is there\`).toBeVisible()
      await expect(added.getByRole('checkbox')).not.toBeChecked()
    }
    const rows = page.getByRole('main').getByRole('listitem')
    const before = await rows.count()
    const names = HABITS.map(({ name }) => name).toSorted((a, b) => a.localeCompare(b))
    await expect(rows).toHaveText(names.map((name) => new RegExp(name)))
    for (let index = 0; index < before; index++) await expect(rows.nth(index)).toContainText(names[0]!.slice(0, 1))
    for (const each of await rows.all()) await expect(each).toBeVisible()
    expect(await rows.all()).toHaveLength(2)
    await visitor.goto('/')
    await expect(visitor.getByText('Read').or(visitor.getByText('Run')).first()).toBeVisible()
    await visitor.context().close()
    for (const [label, value] of Object.entries(labels)) await page.getByLabel(value, { exact: true }).fill(label)
    for (const target of [page.getByText('Read'), page.getByText('Run')]) await expect(target).toBeVisible()
    for (const [name, target] of [['Read', page.getByText('Read')], ['Run', page.getByText('Run')]] as const) await expect(target).toHaveText(name)
    const locators = names.map((name) => page.getByRole('listitem', { name }))
    await expect(locators[0]!).toBeVisible()
    await Promise.all(locators.map(async (each) => { await expect(each).toBeVisible() }))
  })

  test('R1.2: dates, dialogs, windows and numbers', async ({ page, context }) => {
    await page.clock.setFixedTime(new Date('2026-03-01T10:00:00'))
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    page.once('dialog', async (dialog) => {
      expect(dialog.message()).toContain('Sure?')
      await dialog.accept()
    })
    const [popup] = await Promise.all([context.waitForEvent('page'), page.getByRole('link', { name: 'Help' }).click()])
    await expect(popup).toHaveTitle(/Help/)
    const coming = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export' }).click()
    expect((await coming).suggestedFilename()).toMatch(/\.csv$/)
    const answer = await page.goto('/nothing')
    expect(answer?.status()).toBe(404)
    if (answer && answer.status() === 404) await followMenu(page, 'Today')
    const isMissing = answer !== null && answer.ok()
    expect(isMissing).toBe(false)
    const menu = page.getByRole('button', { name: 'Menu' })
    const isPhone = await menu.isVisible()
    const target = isPhone ? menu : page.getByRole('navigation')
    await expect(target).toBeVisible()
    if (!(await menu.isVisible())) return expect(page.getByRole('navigation')).toBeVisible()
    await page.getByLabel('Day').fill(isoDay(1))
    await page.waitForURL((url) => url.pathname === '/done')
    await expect.poll(async () => (await amounts(page.getByRole('listitem'))).reduce((sum, each) => sum + each, 0)).toBeGreaterThan(5)
    await expect(async () => { await page.reload(); await expect(page.getByText('Ready')).toBeVisible() }).toPass({ timeout: 5000 })
    const box = await page.getByRole('main').boundingBox()
    expect(box!.x + box!.width).toBeLessThanOrEqual(390)
    await test.step('the total', async () => {
      const total = Number((await page.getByTestId('total').textContent())?.replace('€', '') ?? 0)
      expect(total).toBeCloseTo(12.5)
      expect({ total, errors }).toEqual({ total: expect.any(Number), errors: [] })
      expect(new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(total)).toBe('€12.50')
    })
    const day = { video: 'Yoga', request: 'none', _own: 1 }
    await expect(page.getByText(day.video)).toBeVisible()
    await expect(page.getByRole('row').filter({ has: page.getByRole('cell', { name: day.request }) })).toHaveCount(1)
    let count = 0
    while (count < 3) { await page.keyboard.press('Tab'); count += 1 }
    switch (count) { case 3: await expect(page.getByRole('link').last()).toBeFocused(); break; default: }
  })
})
`), [])
})

test('says which expectations are about something that is there', (t) => {
  const folder = tempFolder(t)
  write(folder, { 'now/R1.spec.ts': `${HEAD}const see = async (page, name) => {
  await expect(page.getByText(name)).toBeVisible()
}
test('R1.1: a', async ({ page }) => {
  await see(page, 'x')
  await expect(page.getByRole('list'))
    .toHaveCount(1)
})
test('R1.2: b', async ({ page }) => {
  await expect(page.getByText('x')).not.toBeVisible()
  await expect(page.getByText('x')).toHaveCount(0)
  await expect(page.getByText('x')).toBeHidden()
  await expect(page.getByText('x')).toBeVisible({ visible: false })
  await expect(page).toHaveURL('/x')
  expect(await page.getByText('x').isVisible()).toBe(false)
  expect(await page.getByRole('listitem').allTextContents()).toEqual([])
})
` })
  assert.deepEqual(readTests(join(folder, 'now'), join(folder, 'before'), ['R1.1']).tests.map(({ positives }) => positives), [[3, 8], []])
})

test('only what the page shows counts, and neither the clock nor chance', (t) => {
  const positives = (body: string, start = '') => {
    const folder = tempFolder(t)
    write(folder, { 'now/R1.spec.ts': `${HEAD}${start}test('R1.4: a', async ({ page }) => {\n  await page.goto('/')\n  ${body}\n})\n` })
    const { tests, problems: found } = readTests(join(folder, 'now'), join(folder, 'before'), [])
    assert.deepEqual(found, [], body)
    return tests[0]!.positives.length
  }
  const late = 'Date.now() > 1798000000000'
  for (const body of [
    'expect(Date.now()).toBeGreaterThan(1798000000000)', 'expect(Math.random()).toBeGreaterThan(0.5)', 'expect(new Date().getTime()).toBeGreaterThan(5)', `expect(${late}).toBe(true)`, 'expect(1).toBe(1)', 'await expect.poll(() => Date.now()).toBeGreaterThan(5)', 'expect(Date()).toContain("2027")',
    "expect(new Intl.DateTimeFormat('en').format()).toContain('2027')", "expect(['x'].map(Date)[0]).toContain('2027')", 'const now = () => Date.now()\n  expect(now()).toBeGreaterThan(5)', 'const all: number[] = []\n  all.push(Date.now())\n  expect(all[0]).toBeGreaterThan(5)', 'expect({ at: Date.now() }).toEqual({ at: 5 })',
    "const all = [await page.title()]\n  all.push(String(Date.now()))\n  expect(all.at(-1)).toContain('17')", 'expect(Date.now() + (await page.title()).length).toBeGreaterThan(5)', "expect(Date.parse((await page.goto('/'))!.headers().date!)).toBeGreaterThan(5)", 'let isLate = false\n  if (Date.now() > 5) isLate = true\n  expect(isLate).toBe(true)',
    // The page is real, and the clock decides what is looked for or whether.
    `await expect(page.getByText(${late} ? 'Home' : 'zzz')).toBeVisible()`, `const name = ${late} ? 'Home' : 'zzz'\n  await expect(page.getByText(name)).toBeVisible()`, `await expect(page.getByRole('heading')).toHaveText(${late} ? 'Home' : 'zzz')`, `if (${late}) await expect(page.getByText('Home')).toBeVisible()`,
    `if (Date.now() < 5) throw new Error('x')\n  await expect(page.getByText('Home')).toBeVisible()`.replace("new Error('x')", "'x'"), `if (${late}) return\n  await expect(page.getByText('zzz')).toBeVisible()`, `${late} && await expect(page.getByText('Home')).toBeVisible()`, "await expect(page.getByText(['zzz', 'Home'].at(Math.round(Math.random()))!)).toBeVisible()",
    'expect(await page.getByRole("link").count()).toBeGreaterThan(1798000000000 - Date.now())', 'await expect(page.getByRole("link")).toHaveCount(Math.max(1, 1798000000000 - Date.now()))', 'await expect(page.getByRole("link").nth(Math.round(Math.random()))).toBeVisible()',
    'await expect(page.getByText("Home")).toBeVisible({ timeout: Date.now() - 1798000000000 })',
    `await page.getByRole('link', { name: ${late} ? 'About' : 'Home' }).click()\n  await expect(page.getByText('About us')).toBeVisible()`, `await page.goto(\`/\${${late} ? 'about' : ''}\`)\n  await expect(page.getByText('About us')).toBeVisible()`,
    `const pick = () => { if (${late}) return 'Home'; return 'zzz' }\n  await expect(page.getByText(pick())).toBeVisible()`, `await open(page)\n  await expect(page.getByText('About us')).toBeVisible()`,
  ]) assert.equal(positives(body, `const open = async (page) => { await page.goto(\`/\${${late} ? 'about' : ''}\`) }\n`), 0, body)
  for (const body of [
    // Made up by the clock and by chance, and then seen on the page.
    "const name = `Read ${Date.now()}`\n  await page.getByLabel('Name').fill(name)\n  await expect(page.getByText(name)).toBeVisible()", "const name = 'Read ' + Math.floor(Math.random() * 1000)\n  await expect(page.getByRole('listitem')).toHaveText(name)",
    "const today = new Date().toISOString().slice(0, 10)\n  expect(await page.getByRole('main').textContent()).toContain(today)", "const today = new Date().toLocaleDateString('en')\n  expect((await page.getByRole('main').innerText()).includes(today)).toBe(true)", "expect(await page.getByLabel('Year').inputValue()).toBe(String(new Date().getFullYear()))",
    "expect(Number((await page.getByTestId('total').textContent())!.replace('€', ''))).toBe(3)", 'expect(await page.getByRole("listitem").count()).toBeGreaterThan(0)', 'expect(await page.getByRole("listitem").all()).toHaveLength(2)', 'await expect.poll(async () => (await page.getByRole("listitem").allTextContents()).length).toBe(2)',
    'await expect.poll(() => page.getByRole("listitem").count()).toBe(2)', "let asked = ''\n  page.on('dialog', async (dialog) => { asked = dialog.message(); await dialog.accept() })\n  expect(asked).toBe('Sure?')", 'let isOpen = false\n  page.on("popup", () => { isOpen = true })\n  expect(isOpen).toBe(true)',
    "const said: string[] = []\n  page.on('dialog', (dialog) => { said.push(dialog.message()) })\n  expect(said).toContain('Sure?')", 'let seen = 0\n  for (const row of await page.getByRole("listitem").all()) { if (await row.isVisible()) seen += 1 }\n  expect(seen).toBe(2)', 'let seen = 0\n  if (await page.getByText("x").isVisible()) seen++\n  expect(seen).toBe(1)',
    "const texts = await page.getByRole('listitem').allTextContents()\n  expect(texts.map((each) => each.trim()).toSorted()).toEqual(['a', 'b'])", "const labels = { add: 'Add', delete: 'Delete', map: 'Map' }\n  const { map } = labels\n  await expect(page.getByText(labels.add).or(page.getByText(map))).toBeVisible()",
    "const sizes = ['1.4', '2.6'].map(Number).map(Math.round)\n  await expect(page.getByText(String(sizes.reduce((sum, each) => sum + each, 0)))).toBeVisible()", "const day = new Date()\n  if (day.getDay() === 0) day.setDate(day.getDate() + 1)\n  await page.getByLabel('Day').fill('x')\n  await expect(page.getByText('Booked')).toBeVisible()",
  ]) assert.equal(positives(body), 1, body)
})

test('a test that only says what is missing is refused, if this task writes it', (t) => {
  const text = `${HEAD}${good('R1.1: a', "await page.goto('/')\n  await expect(page.getByText('x')).toHaveCount(0)")}`
  assert.match(problems(t, text).join('\n'), /^tests\/acceptance\/R1\.spec\.ts:2 "R1\.1: a" expects only that something is missing.*Add what a visitor sees/)
  assert.deepEqual(problems(t, text.replace('R1.1', 'R1.4')), [])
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
