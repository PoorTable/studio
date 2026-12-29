import { crc32, deflateSync } from 'node:zlib'

export type Paint = (x: number, y: number) => [number, number, number]

export function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length)
  head.write(type, 4, 'latin1')
  const end = Buffer.alloc(4)
  end.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])))
  return Buffer.concat([head, data, end])
}

/** A PNG. Each row uses the next of the five ways to store it. */
export function png(width: number, height: number, paint: Paint, channels = 3): Buffer {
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
