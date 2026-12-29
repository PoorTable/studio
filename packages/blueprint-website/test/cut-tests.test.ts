import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { withoutTests } from '../src/checks/cut-tests.ts'

const HEAD = "import { expect, test } from '../support'\n"
const one = (id: string, body = "await page.goto('/')") => `test('${id}: it works', async ({ page }) => {\n  ${body}\n})\n`

test('cuts out the tests of a criterion and leaves the rest word for word', () => {
  const text = readFileSync(join(import.meta.dirname, '../sample/tests/acceptance/R1.spec.ts'), 'utf8')
  const start = text.indexOf("test('R1.2:")
  const end = text.indexOf("test('R1.3:")
  assert.equal(withoutTests(text, ['R1.2']), text.slice(0, start) + text.slice(end))
  assert.equal(withoutTests(text, ['R1.9']), text)
  assert.equal(withoutTests(text, []), text)
})

test('cuts out several tests of several criteria, the first and the last one too, and knows R1.1 from R1.10', () => {
  const text = `${HEAD}\n${one('R1.1')}\n${one('R1.10')}\n${one('R1.1')}\n${one('R1.2')}`
  assert.equal(withoutTests(text, ['R1.1', 'R1.2']), `${HEAD}\n${one('R1.10')}`)
  assert.equal(withoutTests(text, ['R1.10']), `${HEAD}\n${one('R1.1')}\n${one('R1.1')}\n${one('R1.2')}`)
})

test('finds the end of a test whatever is in it', () => {
  const odd = [
    "await expect(page.getByText(`\n})\n`)).toBeVisible()", "await page.getByLabel('})').fill('test(')", 'if (/[})]/.test("x")) {\n}', "// })\n  await page.goto('/')",
  ]
  const other = one('R1.2', "await expect(page).toHaveTitle('x')")
  for (const body of odd) assert.equal(withoutTests(`${HEAD}\n${one('R1.1', body)}\n${other}`, ['R1.1']), `${HEAD}\n${other}`, body)
  const short = `${HEAD}test("R1.1: x", async () => {})\ntest("R1.2: y", async () => {});\n`
  assert.equal(withoutTests(short, ['R1.1']), `${HEAD}test("R1.2: y", async () => {});\n`)
  const grouped = `${HEAD}\ntest.describe('at night', () => {\n  test('R1.1: x', async () => {\n  })\n\n  test('R1.2: y', async () => {\n  })\n})\n`
  assert.equal(withoutTests(grouped, ['R1.1']), `${HEAD}\ntest.describe('at night', () => {\n  test('R1.2: y', async () => {\n  })\n})\n`)
  assert.equal(withoutTests(`${HEAD}\n// Only at night.\n${one('R1.1')}\n${one('R1.2')}`, ['R1.1']), `${HEAD}\n${one('R1.2')}`, 'with what is said about it')
})

test('takes a helper out of the import when only the cut test needed it', () => {
  const text = `import { expect, followMenu, test } from '../support'\n\n${one('R1.1', "await followMenu(page, 'Home')")}\n${one('R1.2', "await expect(page).toHaveTitle('x')")}`
  assert.equal(withoutTests(text, ['R1.1']), `${HEAD}\n${one('R1.2', "await expect(page).toHaveTitle('x')")}`)
})

test('gives up rather than leave something behind that the checks refuse and nobody may change', () => {
  const helper = "const add = async (page: Page) => {\n  await page.goto('/')\n}\n"
  assert.equal(withoutTests(`${HEAD}${helper}\n${one('R1.1', 'await add(page)')}\n${one('R1.2')}`, ['R1.1']), null, 'a helper that nothing uses now')
  assert.equal(withoutTests(`${HEAD}const [first, second] = ['a', 'b']\n${one('R1.1', 'await page.goto(second)')}\n${one('R1.2', 'await page.goto(first)')}`, ['R1.1']), null)
  assert.equal(withoutTests(`${HEAD}\ntest(\n  'R1.1: x',\n  async () => {},\n)\n${one('R1.2')}`, ['R1.1']), null, 'a form that it does not know')
  assert.equal(withoutTests(`${HEAD}\ntest('R1.1: x', async () => {\n`, ['R1.1']), null, 'a test without an end')
  assert.equal(withoutTests(`${HEAD}\n${one('R1.1')}`, ['R1.1']), null, 'no test is left')
  assert.equal(withoutTests(`${HEAD}${helper}\n${one('R1.1', 'await add(page)')}\n${one('R1.2', 'await add(page)')}`, ['R1.1']), `${HEAD}${helper}\n${one('R1.2', 'await add(page)')}`)
})
