import assert from 'node:assert/strict'
import { test } from 'node:test'
import { differenceIn, readPicture, sizeOf } from '../src/checks/pictures.ts'
import { png, type Paint } from './png.ts'

const stripes: Paint = (x, y) => [(x * 7) % 256, (y * 11) % 256, 90]

test('reads a picture in every way that rows are stored, with and without see-through parts', () => {
  for (const channels of [3, 4]) {
    const { width, height, colorAt } = readPicture(png(17, 23, stripes, channels))
    assert.deepEqual([width, height], [17, 23])
    for (let y = 0; y < 23; y++) for (let x = 0; x < 17; x++) assert.deepEqual(colorAt(x, y), stripes(x, y), `${channels} ${x} ${y}`)
  }
})

test('says where two pictures differ, only inside the part that is looked at', () => {
  const box: Paint = (x, y) => (x >= 10 && x < 20 && y >= 30 && y < 40 ? [255, 0, 0] : stripes(x, y))
  const [a, b] = [readPicture(png(100, 100, stripes)), readPicture(png(100, 100, box))]
  const whole = { x: 0, y: 0, width: 100, height: 100 }
  assert.equal(differenceIn(a, whole, a, whole), null)
  assert.deepEqual(differenceIn(a, whole, b, whole), { share: 0.01, from: 30, to: 40 })
  assert.equal(differenceIn(a, { ...whole, height: 25 }, b, { ...whole, height: 25 }), null)
  // Another size is a difference as far as one goes beyond the other.
  const longer = differenceIn(a, { ...whole, height: 50 }, a, whole)
  assert.deepEqual(longer, { share: 0.5, from: 50, to: 100 })
})

test('colors that nobody can tell apart are the same', () => {
  const almost: Paint = (x, y) => stripes(x, y).map((each) => Math.min(255, each + 3)) as [number, number, number]
  const whole = { x: 0, y: 0, width: 20, height: 20 }
  assert.equal(differenceIn(readPicture(png(20, 20, stripes)), whole, readPicture(png(20, 20, almost)), whole), null)
})

test('files that only pretend to be pictures are refused, and none can fill the memory', () => {
  const good = png(4, 4, stripes)
  assert.deepEqual(sizeOf(good), { width: 4, height: 4 })
  assert.equal(sizeOf(Buffer.from('passed')), undefined)
  assert.throws(() => readPicture(Buffer.from('<svg onload="x">')), /isn't a PNG/)
  const huge = Buffer.from(good)
  huge.writeUInt32BE(100_000, 16)
  huge.writeUInt32BE(100_000, 20)
  assert.throws(() => readPicture(huge), /too large/)
  assert.throws(() => readPicture(good.subarray(0, 50)), /isn't complete/)
  assert.throws(() => readPicture(png(4, 4, stripes).fill(0, 45, 50)), /isn't complete/)
})
