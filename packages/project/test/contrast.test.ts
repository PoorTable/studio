import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contrast, withReadableText, type Direction } from '../src/index.ts'

const colors: Direction['colors'] = {
  background: '#ffffff', surface: '#f3f3f0', text: '#1B1B1A', 'text-muted': '#5a5a55', border: '#d4d4ce', primary: '#1b1b1a', 'on-primary': '#ffffff',
  accent: '#ffd84d', 'on-accent': '#1b1b1a', danger: '#b3261e', 'on-danger': '#ffffff', success: '#1e6b3a', focus: '#1f5fd0',
}
const fixed = (changes: Partial<Direction['colors']>) => withReadableText({ ...colors, ...changes })

function hueOf(color: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16)) as [number, number, number]
  return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI
}

test('contrast is what WCAG 2 says', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21)
  assert.equal(contrast('#ABCDEF', '#abcdef'), 1)
  // The lightest gray on white that is enough for text, and the next one, which isn't.
  assert.equal(contrast('#767676', '#ffffff').toFixed(2), '4.54')
  assert.equal(contrast('#ffffff', '#777777').toFixed(2), '4.48')
})

test('colors that can be read stay exactly as they were written', () => {
  assert.deepEqual(withReadableText(colors), { colors, changed: [] })
})

test('a color that just misses is moved by the least that is enough', () => {
  const { colors: now, changed } = fixed({ surface: '#ffffff', 'text-muted': '#777777' })
  assert.deepEqual(changed, [{ color: 'text-muted', from: '#777777', to: '#767676' }])
  assert.deepEqual(now, { ...colors, surface: '#ffffff', 'text-muted': '#767676' })
})

test('text gets darker or lighter, whichever is the shorter way, and keeps its hue', () => {
  for (const [on, under, darker] of [['#d9694a', '#fff3c2', true], ['#7a5cc0', '#14121c', false], ['#4f8f86', '#ffffff', true], ['#5b7fc7', '#23301f', false]] as const) {
    const { to } = fixed({ primary: under, 'on-primary': on }).changed[0]!
    const ratio = contrast(to, under)
    assert.ok(ratio >= 4.5 && ratio < 4.6, `${on} on ${under} became ${to}, ${ratio}`)
    assert.equal(contrast(to, '#ffffff') > contrast(on, '#ffffff'), darker, on)
    assert.ok(Math.abs(hueOf(to) - hueOf(on)) < 2, `${on} became ${to}`)
  }
  // White on orange can't get any lighter, so it has to go the long way.
  assert.ok(contrast(fixed({ accent: '#ff8a3d', 'on-accent': '#ffffff' }).colors['on-accent'], '#ff8a3d') >= 4.5)
})

test('text on several backgrounds has to pass on all of them', () => {
  const { colors: now, changed } = fixed({ background: '#ffffff', surface: '#d0d0d0', text: '#707070', 'text-muted': '#333333' })
  assert.deepEqual(changed.map(({ color }) => color), ['text'])
  assert.ok(contrast(now.text, '#ffffff') >= 4.5 && contrast(now.text, '#d0d0d0') >= 4.5)
})

test('when no lightness is enough, the color stays and the others are still put right', () => {
  const { colors: now, changed } = fixed({ background: '#ffffff', surface: '#707070', text: '#333333', 'text-muted': '#444444', 'on-primary': '#555555' })
  assert.deepEqual(changed.map(({ color }) => color), ['on-primary'])
  assert.deepEqual([now.text, now['text-muted']], ['#333333', '#444444'])
})

test('only text is moved, because the other colors make the look', () => {
  assert.deepEqual(fixed({ danger: '#ff9b9b', 'on-danger': '#1b1b1a', success: '#8fe0a8', focus: '#ffffff' }).changed, [])
})

test('for any two colors, the text can be read afterwards', () => {
  let seed = 7
  const any = () => `#${Array.from({ length: 3 }, () => ((seed = (seed * 48271) % 2147483647) % 256).toString(16).padStart(2, '0')).join('')}`
  for (let n = 0; n < 500; n++) {
    const [on, under] = [any(), any()]
    const now = fixed({ primary: under, 'on-primary': on }).colors['on-primary']
    assert.ok(contrast(now, under) >= 4.5, `${on} on ${under} became ${now}`)
  }
})
