import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeFor, USUAL_SIZE } from '../src/place.ts'

const screen = { x: 0, y: 25, width: 1512, height: 920 }
const second = { x: 1512, y: 0, width: 1920, height: 1080 }

test('the window comes back where it was', () => {
  const kept = { x: 1600, y: 100, width: 1200, height: 800, maximized: true }
  assert.deepEqual(placeFor(JSON.stringify(kept), [screen, second]), kept)
})

test('a window that would be out of reach opens in the usual place, in its old size', () => {
  const kept = { x: 1600, y: 100, width: 1200, height: 800, maximized: false }
  assert.deepEqual(placeFor(JSON.stringify(kept), [screen]), { width: 1200, height: 800, maximized: false })
  // Only its lower edge would show, where nobody can grab it.
  assert.deepEqual(placeFor(JSON.stringify({ ...kept, x: 100, y: -700 }), [screen]), { width: 1200, height: 800, maximized: false })
  assert.deepEqual(placeFor(JSON.stringify({ ...kept, x: 100, y: 25, width: 5000, height: 4000 }), [screen]), { width: 1512, height: 920, maximized: false })
})

test('without a usable note it opens in the usual size, and never larger than the screen', () => {
  for (const kept of [null, '', '{', 'null', '[]', '{"width":"1"}', '{"x":0,"y":0,"width":null,"height":1}']) assert.deepEqual(placeFor(kept, [screen]), { ...USUAL_SIZE, maximized: false }, String(kept))
  assert.deepEqual(placeFor(null, [{ x: 0, y: 0, width: 1000, height: 700 }]), { width: 1000, height: 700, maximized: false })
})
