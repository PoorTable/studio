import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { applyLook } from '../src/look/apply.ts'
import { bakeryLook, habitLook } from './looks.ts'
import { check, newProject } from './project.ts'

const CSS = 'src/features/habits/list.module.css'
const TSX = 'src/features/habits/list.tsx'

/** One declaration or element for each line, with what the check has to say about it. Null means that it's fine. */
async function judge(t: TestContext, file: string, before: string, cases: [line: string, says: RegExp | null][], after = '') {
  const folder = await newProject(t, { [file]: `${before}\n${cases.map(([line]) => line).join('\n')}\n${after}\n` })
  const { lines } = await check(folder, 'design')
  const first = before.split('\n').length + 1
  for (const [index, [line, says]] of cases.entries()) {
    const said = lines.filter((each) => each.startsWith(`${file}:${first + index} `))
    if (says) assert.ok(said.length === 1 && says.test(said[0]!), `${line}\n${said.join('\n') || 'Nothing was said.'}`)
    else assert.deepEqual(said, [], line)
  }
  assert.equal(lines.filter((line) => line.startsWith(file)).length, cases.filter(([, says]) => says).length, lines.join('\n'))
}

test('a new project has no problems, whatever its look is', async (t) => {
  const folder = await newProject(t)
  assert.deepEqual(await check(folder, 'design'), { code: 0, lines: ['design: no problems'] })
  for (const direction of [...habitLook.directions, ...bakeryLook.directions]) {
    await applyLook(folder, direction)
    assert.deepEqual((await check(folder, 'design')).lines, ['design: no problems'], direction.name)
  }
})

test('colors, fonts and sizes in CSS are tokens', (t) => judge(t, CSS, '.list {', [
  ['color: var(--color-text);', null],
  ['color: #ff0000;', /uses the color #ff0000\. Use a token: var\(--color-text\)/],
  ['background: rgb(0 0 0 / 50%);', /uses the color rgb\(…\).*var\(--color-surface\)/],
  ['border: var(--line-thin) solid Tomato;', /uses the color Tomato/],
  ['background: color-mix(in srgb, var(--color-text), transparent);', /uses the color color-mix\(…\)/],
  ['outline-color: currentColor;', null],
  ['background: url(/red.png) no-repeat;', null],
  ['padding: 15px;', /padding uses the size 15px\. Use a token: var\(--space-4\), which is 1rem/],
  ['margin: 0 auto -.5rem;', /uses the size -\.5rem\. Use a token: var\(--space-2\)/],
  ['padding: calc(2 * var(--space-4)) 0;', null],
  ['width: min(100% - 2rem, var(--width-page));', /uses the size 2rem/],
  ['width: 100%;', null],
  ['height: 50dvh;', null],
  ['grid-template-columns: repeat(auto-fit, minmax(0, 1fr));', null],
  ['border-radius: 8px;', /Use a token: var\(--radius-/],
  ['font-size: 18px;', /font-size is 18px\. Use a token: var\(--size-body\), which is/],
  ['font-size: var(--size-large);', null],
  ['font-weight: bold;', /font-weight is bold\. Use a token: .*var\(--weight-strong\)/],
  ["font-family: 'Comic Sans MS';", /font-family is .*var\(--font-heading\), var\(--font-body\)/],
  ['font: 16px serif;', /Set font-family, font-size and font-weight one by one/],
  ['line-height: 1.2;', /line-height is 1\.2/],
  ['color: var(--color-blue);', /There's no token --color-blue\. There are --color-background, /],
  ['--own-gap: var(--space-2);', null],
  ['gap: var(--own-gap);', null],
  ['--space-4: var(--space-5);', /--space-4 is a token and can't be changed here/],
  ['background-image: url(https://example.com/a.png);', /Loads a file from another server/],
  ['transition: opacity var(--time-quick);', null],
  ['opacity: 0.5;', null],
  ['order: 1;', null],
], '}'))

test('layouts change at one width, and fonts come from the look', (t) => judge(t, CSS, '.list { gap: 0; }', [
  ['@media (min-width: 48rem) { .list { gap: var(--space-2); } }', null],
  ['@media (prefers-reduced-motion: reduce) { .list { transition: none; } }', null],
  ['@media (min-width:48rem) { .list { gap: var(--space-2); } }', null],
  ['@media screen and (min-width: 48rem) and (hover: hover) { .list { gap: var(--space-2); } }', null],
  ['@media (width < 48rem) { .list { gap: 0; } }', null],
  ['@media (hover: hover) and (pointer: fine), (forced-colors: active) { .list { gap: 0; } }', null],
  ['@media (min-width: 48rem) and (max-width: 70rem) { .list { gap: 0; } }', /changes at one width only/],
  ['@media (max-width: 600px) { .list { gap: 0; } }', /changes at one width only\. Use @media \(min-width: 48rem\)/],
  ["@font-face { src: url(/a.woff2); }", /@font-face doesn't belong here/],
]))

test('styles of a feature are its own, and broken CSS is named as such', async (t) => {
  const { lines } = await check(await newProject(t, { 'src/app/extra.css': 'h1 { color: inherit; }\n', 'src/app/broken.module.css': '.a {\n  color: inherit;\n' }), 'design')
  assert.equal(lines.length, 2, lines.join('\n'))
  assert.match(lines[0]!, /^src\/app\/broken\.module\.css:1 This isn't valid CSS/)
  assert.match(lines[1]!, /^src\/app\/extra\.css:1 .*Rename the file to end in \.module\.css/)
})

test('features build with the shared components', (t) => judge(t, TSX, 'export const parts = [', [
  ['<Button key="1">Add</Button>,', null],
  ['<button key="2">Add</button>,', /<button> is only for src\/ui\. Use Button from '@\/ui'/],
  ['<a key="3" href="/x">x</a>,', /Use Link from '@\/ui'/],
  ['<input key="4" type="hidden" name="id" />,', /Give the value to the action.*save\.bind\(null, id\)/],
  ['<input key="5" name="id" />,', /Use TextField or Checkbox/],
  ['<div key="6" role="button">x</div>,', /<div role="button"> rebuilds a shared component\. Use Button/],
  ['<span key="7" onClick={go}>x</span>,', /can't be reached with the keyboard/],
  ['<div key="8" className="p-4 text-red-500">x</div>,', /does nothing: the site has no global classes and no Tailwind/],
  ['<div key="9" className={styles.list}>x</div>,', null],
  ['<style key="10">{css}</style>,', /Styles go into a \.module\.css file/],
  ['<main key="11">x</main>,', /Use Page/],
  ['<section key="12"><h2>x</h2><p>y</p></section>,', null],
], ']'))

test('colors and sizes in props are tokens too', (t) => judge(t, TSX, 'export const parts = [', [
  ["<p key='1' style={{ color: 'var(--color-danger)', width: `${share}%`, opacity: 0.5 }} />,", null],
  ["<p key='2' style={{ color: 'red' }} />,", /color uses the color red/],
  ["<p key='3' style={{ marginTop: 12 }} />,", /margin-top uses the size 12px\. Use a token: var\(--space-3\)/],
  ["<p key='4' style={{ width: `${count * 4}px` }} />,", /width uses the size/],
  ["<p key='5' style={{ background: `rgb(${r}, 0, 0)` }} />,", /background uses the color rgb/],
  ["<p key='6' style={box} />,", /Write the object right here/],
  ["<path key='7' fill='#123456' />,", /fill uses the color #123456/],
  ["<path key='8' fill='currentColor' stroke='none' />,", null],
  ["<img key='9' src='https://example.com/a.png' alt='' />,", /Loads a file from another server/],
  ["<Link key='10' href='#add'>Add</Link>,", null],
  ["'#ff8800',", /Uses the color #ff8800/],
  ["'#1',", null],
  ["{ href: '#add', label: 'Add' },", null],
  ["<Link key='11' href={'#add'}>Add</Link>,", null],
  ["<Link key='12' href={isOpen ? '#add2' : '#bed'}>Add</Link>,", null],
  ["document.querySelector('#add1'),", null],
  ["{ label: 'Order #4711', short: '#4711' },", null],
  ["{ color: '#add' },", /Uses the color #add/],
  ["{ text: '#fff' },", /Uses the color #fff/],
  ["{ text: '#1a2b3c' },", /Uses the color #1a2b3c/],
], ']'))

test('names that a script or another style sheet sets may be used', async (t) => {
  const folder = await newProject(t, {
    [CSS]: '.bar { width: var(--share); gap: var(--own-gap); }\n', 'src/features/habits/other.module.css': '.a { --own-gap: var(--space-2); }\n',
    [TSX]: "export const Bar = ({ share }: { share: number }) => <p style={{ '--share': `${share}%` } as object} />\n",
  })
  assert.deepEqual((await check(folder, 'design')).lines, ['design: no problems'])
})

test('scripts and styles that the checks can not read are refused', async (t) => {
  const names = ['list.js', 'list.jsx', 'list.mjs', 'list.cjs', 'list.mts', 'list.cts', 'list.mdx', 'list.TS', 'list.scss']
  const { lines } = await check(await newProject(t, Object.fromEntries(names.map((name, index) => [`src/features/habits/${index}/${name}`, ''])) ), 'design')
  assert.equal(lines.length, names.length, lines.join('\n'))
  for (const [index, name] of names.entries()) assert.match(lines[index]!, new RegExp(`^src/features/habits/${index}/${name.replace('.', '\\.')}:1 The checks can't read this kind of file\\. .*(?:\\.tsx|\\.module\\.css)`))
})

test('nobody builds a second version of a shared component or brings other fonts', (t) => judge(t, TSX, '', [
  ["import NextLink from 'next/link'", /Use Link from '@\/ui'/],
  ["import { Inter } from 'next/font/google'", /two fonts/],
  ['export function Card() { return null }', /already has a component called Card/],
  ['const Tabs = () => null', /already has a component called Tabs/],
  ['export const HabitCard = () => [NextLink, Inter, Tabs]', null],
]))

test('a new shared component has to be planned', async (t) => {
  const folder = await newProject(t)
  const index = join(folder, 'src/ui/index.ts')
  writeFileSync(index, `${readFileSync(index, 'utf8')}export { Chart } from './chart'\n`)
  const { lines } = await check(folder, 'design')
  assert.equal(lines.length, 1)
  assert.match(lines[0]!, /^src\/ui\/index\.ts:\d+ Chart is a new shared component that studio\/plan\.yaml doesn't list/)
  writeFileSync(join(folder, 'studio/plan.yaml'), 'tasks:\n  - { id: T1, components: [Chart] }\n')
  assert.deepEqual((await check(folder, 'design')).lines, ['design: no problems'])
})

test('the CSS of the tokens always matches the tokens', async (t) => {
  const folder = await newProject(t)
  const css = join(folder, 'src/ui/tokens.css')
  writeFileSync(css, readFileSync(css, 'utf8').replace('--space-4: ', '--space-4: 1'))
  assert.match((await check(folder, 'design')).lines[0]!, /^src\/ui\/tokens\.css:1 Doesn't match studio\/design\/tokens\.json.*npm run tokens/)
})
