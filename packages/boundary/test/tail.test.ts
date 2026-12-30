import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tail } from '../src/tail.ts'

test('keeps the end of a text', () => {
  const text = tail(5)
  assert.equal(text.all(), '')
  for (const piece of ['ab', 'cd', 'efghijklmnop', 'q', 'r']) text.add(piece)
  assert.equal(text.all(), 'nopqr')
})

test('many tiny pieces cost next to nothing', () => {
  const text = tail(200_000)
  text.add('x'.repeat(200_000))
  const start = performance.now()
  for (let i = 0; i < 200_000; i++) text.add('y')
  assert.ok(performance.now() - start < 1000)
  assert.equal(text.all(), 'y'.repeat(200_000))
})
