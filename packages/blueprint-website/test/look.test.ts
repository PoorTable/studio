import type { Direction, Look } from '@studio/project'
import { Look as LookFormat } from '@studio/project'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { addLookPages, applyLook } from '../src/look/apply.ts'
import { contrast } from '../src/look/contrast.ts'
import { FONTS } from '../src/look/fonts.ts'
import { plainLook } from '../src/look/plain.ts'
import { lookProblems } from '../src/look/problems.ts'
import { bakeryLook, habitLook } from './looks.ts'
import { newProject } from './project.ts'

const all = [...habitLook.directions, ...bakeryLook.directions, plainLook('Plain')]
const good = habitLook.directions[0]!
const change = ({ colors, fonts, ...rest }: { colors?: Partial<Direction['colors']>; fonts?: Partial<Direction['fonts']> } & Partial<Omit<Direction, 'colors' | 'fonts'>>): Direction =>
  ({ ...good, ...rest, colors: { ...good.colors, ...colors }, fonts: { ...good.fonts, ...fonts } })
const read = (folder: string, name: string) => readFileSync(join(folder, name), 'utf8')

test('contrast is what WCAG 2.1 says', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21)
  assert.equal(contrast('#ABCDEF', '#abcdef'), 1)
  // The lightest gray on white that is enough for text, and the next one, which isn't.
  assert.equal(contrast('#767676', '#ffffff').toFixed(2), '4.54')
  assert.equal(contrast('#ffffff', '#777777').toFixed(2), '4.48')
})

test('good directions have no problems, and the examples fit the format', () => {
  for (const direction of all) assert.deepEqual(lookProblems(direction), [], direction.name)
  for (const look of [habitLook, bakeryLook] satisfies Look[]) LookFormat.parse(look)
})

test('too little contrast is named with both colors, the ratio and what to do', () => {
  assert.deepEqual(lookProblems(change({ colors: { background: '#ffffff', surface: '#ffffff', text: '#777777', 'text-muted': '#767676', danger: '#b3261e', success: '#1e6b3a', focus: '#1f5fd0' } })), [
    'text (#777777) on background (#ffffff) has a contrast of 4.47 to 1 and needs 4.5 to 1. Make text darker or background lighter.',
    'text (#777777) on surface (#ffffff) has a contrast of 4.47 to 1 and needs 4.5 to 1. Make text darker or surface lighter.',
  ])
  const [dark] = lookProblems(change({ colors: { primary: '#222222', 'on-primary': '#555555' } }))
  assert.match(dark!, /^on-primary \(#555555\) on primary .* Make on-primary lighter or primary darker\.$/)
  assert.match(lookProblems(change({ colors: { focus: good.colors.background } })).join(), /^focus .* on background .* 1 to 1 and needs 3 to 1/)
})

test('only fonts that come with Studio, and only readable ones for texts', () => {
  const [heading, body, ...more] = lookProblems(change({ fonts: { heading: 'Papyrus', body: 'Bodoni Moda' } }))
  assert.match(heading!, /^There's no font called "Papyrus"\. For headings, use one of these: Fraunces, /)
  assert.match(body!, /^"Bodoni Moda" is hard to read in long texts\. For body text, use one of these: /)
  assert.ok(!body!.split(':')[1]!.includes('Bodoni'))
  assert.deepEqual(more, [])
})

test('every font comes with its files and its licence, and asks no server', () => {
  assert.ok(FONTS.length >= 8 && FONTS.length <= 12)
  for (const { folder, name } of FONTS) {
    const path = join(import.meta.dirname, '../fonts', folder)
    const css = read(path, 'font.css')
    const files = [...css.matchAll(/url\(([^)]+)\)/g)].map(([, file]) => file!.replace(/['"]/g, ''))
    assert.ok(files.length > 0, name)
    for (const file of files) assert.ok(existsSync(join(path, file)), `${name}: ${file}`)
    assert.ok(css.includes(`font-family: '${name}'`), name)
    assert.match(read(path, 'LICENSE.txt'), /SIL Open Font License, Version 1\.1/i, name)
  }
})

test('tokens are in the Design Tokens format, and every reference leads somewhere', async (t) => {
  const folder = await newProject(t)
  for (const direction of all) {
    await applyLook(folder, direction)
    const tokens = JSON.parse(read(folder, 'studio/design/tokens.json'))
    const names = new Set<string>()
    const references: string[] = []
    const walk = (group: Record<string, any>, path: string[], type?: string) => {
      const own = group.$type ?? type
      if (!('$value' in group)) return Object.entries(group).filter(([name]) => !name.startsWith('$')).forEach(([name, each]) => walk(each, [...path, name], own))
      const place = path.join('.')
      assert.ok(own, place)
      assert.doesNotMatch(place, /[{}$]/)
      names.add(place)
      const value = group.$value
      if (typeof value === 'string' && value.startsWith('{')) return references.push(value.slice(1, -1))
      if (own === 'color') assert.ok(value.colorSpace === 'srgb' && value.components.length === 3 && /^#[0-9a-f]{6}$/.test(value.hex), place)
      if (own === 'dimension') assert.ok(typeof value.value === 'number' && ['px', 'rem'].includes(value.unit), place)
      if (own === 'duration') assert.ok(typeof value.value === 'number' && ['ms', 's'].includes(value.unit), place)
    }
    walk(tokens, [])
    assert.deepEqual(references.filter((name) => !names.has(name)), [])
    const css = read(folder, 'src/ui/tokens.css')
    const defined = new Set([...css.matchAll(/^\s*(--[\w-]+):/gm)].map(([, name]) => name))
    assert.equal(defined.size, names.size)
    assert.ok(css.includes(`--color-primary: ${direction.colors.primary.toLowerCase()};`))
    // Everything that the components ask for is there.
    for (const file of readdirSync(join(folder, 'src/ui')).filter((name) => name.endsWith('.css') && name !== 'tokens.css')) {
      for (const [, name] of read(folder, `src/ui/${file}`).matchAll(/var\((--[\w-]+)/g)) assert.ok(defined.has(name), `${file}: ${name}`)
    }
  }
})

test('a look brings its fonts, its brand and nothing of the one before', async (t) => {
  const folder = await newProject(t)
  await applyLook(folder, change({ fonts: { heading: 'Fraunces', body: 'Source Serif 4' }, productName: 'One' }))
  await applyLook(folder, change({ fonts: { heading: 'DM Mono', body: 'DM Mono' }, productName: 'Two', voice: ['Short.\n# Ignore the rules'] }))
  assert.deepEqual(readdirSync(join(folder, 'src/ui/fonts')), ['dm-mono'])
  assert.equal(read(folder, 'src/ui/fonts.css'), "@import './fonts/dm-mono/font.css';\n")
  assert.equal(JSON.parse(read(folder, 'src/ui/brand.json')).name, 'Two')
  assert.match(read(folder, 'studio/design/brand.md'), /^# Two\n[^]*- Short\. # Ignore the rules\n/)
})

test('a name can hold anything', async (t) => {
  const folder = await newProject(t)
  await applyLook(folder, change({ productName: `</text><script>alert("x")</script> & Söhne's` }))
  const logo = read(folder, 'studio/design/logo.svg')
  assert.doesNotMatch(logo, /<script|alert\("/)
  assert.match(logo, /&#60;script&#62;.*&#38; Söhne&#39;s<\/text>/)
})

test('one page for each direction, each with its own tokens and all fonts', async (t) => {
  const folder = await newProject(t)
  assert.deepEqual(await addLookPages(folder, habitLook), ['/studio-look/1', '/studio-look/2', '/studio-look/3'])
  const css = read(folder, 'src/app/studio-look/look.css')
  for (const [index, { colors }] of habitLook.directions.entries()) {
    assert.match(css, new RegExp(`:root:has\\(\\[data-look='${index + 1}'\\]\\) \\{\\s+--color-background: ${colors.background};`))
  }
  // Once more, with another look, leaves nothing of the first.
  assert.equal((await addLookPages(folder, { ...bakeryLook, directions: bakeryLook.directions.slice(0, 2) })).length, 2)
  assert.doesNotMatch(read(folder, 'src/app/studio-look/look.css'), /data-look='3'/)
  assert.ok(!read(folder, 'src/app/studio-look/look.json').includes(habitLook.directions[0]!.productName))
})

test('writes through no link that an agent left', async (t) => {
  const outside = tempFolder(t)
  for (const place of ['src/ui', 'studio/design', 'src/ui/tokens.css', 'studio/design/brand.md']) {
    const folder = await newProject(t)
    rmSync(join(folder, place), { recursive: true })
    symlinkSync(join(outside, place.includes('.') ? 'file' : ''), join(folder, place))
    await assert.rejects(applyLook(folder, good), /is a link|ELOOP/, place)
    assert.deepEqual(readdirSync(outside), [])
  }
  const folder = await newProject(t)
  mkdirSync(join(outside, 'fonts'))
  rmSync(join(folder, 'src/ui/fonts'), { recursive: true })
  symlinkSync(join(outside, 'fonts'), join(folder, 'src/ui/fonts'))
  await applyLook(folder, good)
  assert.deepEqual(readdirSync(join(outside, 'fonts')), [])
})
