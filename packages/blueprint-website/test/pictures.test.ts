import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { differenceIn, readPicture, sizeOf } from '../src/checks/pictures.ts'

type Paint = (x: number, y: number) => [number, number, number]

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length)
  head.write(type, 4, 'latin1')
  const end = Buffer.alloc(4)
  end.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])))
  return Buffer.concat([head, data, end])
}

/** A PNG. Each row uses the next of the five ways to store it. */
function png(width: number, height: number, paint: Paint, channels = 3): Buffer {
  const size = width * channels
  const raw = Buffer.alloc((size + 1) * height)
  const at = (x: number, y: number) => (x < 0 || y < 0 ? 0 : [...paint(Math.floor(x / channels), y), 255][x % channels]!)
  for (let y = 0; y < height; y++) {
    const way = y % 5
    raw[y * (size + 1)] = way
    for (let x = 0; x < size; x++) {
      const [left, up, corner] = [at(x - channels, y), at(x, y - 1), at(x - channels, y - 1)]
      const guess = left + up - corner
      const near = [left, up, corner].toSorted((a, b) => Math.abs(guess - a) - Math.abs(guess - b))[0]!
      raw[y * (size + 1) + 1 + x] = (at(x, y) - [0, left, up, (left + up) >> 1, near][way]!) & 255
    }
  }
  const about = Buffer.alloc(13)
  about.writeUInt32BE(width, 0)
  about.writeUInt32BE(height, 4)
  about.set([8, channels === 4 ? 6 : 2], 8)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', about), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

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
