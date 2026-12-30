// Reads the PNG files that the browser makes. Generated code ran next to it, so a file can hold anything.
import { inflateSync } from 'node:zlib'

export interface Part { x: number; y: number; width: number; height: number }

export interface Difference {
  /** Of the part that was compared, from 0 to 1. */
  share: number
  /** The first and the last row that differ. */
  from: number
  to: number
}

export interface Picture {
  width: number
  height: number
  colorAt(x: number, y: number): [red: number, green: number, blue: number]
}

const START = Buffer.from('89504e470d0a1a0a', 'hex')
const MOST_PIXELS = 1280 * 8000
/** Of 255. Below that, nobody sees the difference. */
const SAME_COLOR = 12

/** The size that a PNG says it has. Undefined for anything else. */
export function sizeOf(file: Buffer): { width: number; height: number } | undefined {
  return file.length > 33 && file.subarray(0, 8).equals(START) && file.toString('latin1', 12, 16) === 'IHDR' ? { width: file.readUInt32BE(16), height: file.readUInt32BE(20) } : undefined
}

export function readPicture(file: Buffer): Picture {
  const size = sizeOf(file)
  // 8 bits for each color, with or without a fourth value, and not interlaced: what Chromium writes.
  const channels = { 2: 3, 6: 4 }[file[25] ?? 0]
  if (!size || file[24] !== 8 || !channels || file[28] !== 0) throw new Error("This isn't a PNG file from the browser.")
  const { width, height } = size
  if (width * height === 0 || width * height > MOST_PIXELS) throw new Error('This picture is too large.')
  const row = width * channels
  const pixels = unpack(file, (row + 1) * height)
  for (let y = 0; y < height; y++) restore(pixels, y * (row + 1) + 1, row, channels, y === 0)
  return {
    width, height,
    colorAt(x, y) {
      const at = y * (row + 1) + 1 + x * channels
      return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]
    },
  }
}

function unpack(file: Buffer, length: number): Buffer {
  const packed: Buffer[] = []
  for (let at = 8; at + 8 <= file.length;) {
    const end = at + 8 + file.readUInt32BE(at)
    if (file.toString('latin1', at + 4, at + 8) === 'IDAT') packed.push(file.subarray(at + 8, end))
    at = end + 4
  }
  try {
    const pixels = inflateSync(Buffer.concat(packed), { maxOutputLength: length })
    if (pixels.length === length) return pixels
  } catch {
    // Said below.
  }
  throw new Error("This picture isn't complete.")
}

/** PNG stores each row as the difference to the values left of it and above it, in one of five ways. */
function restore(pixels: Buffer, start: number, row: number, channels: number, isFirst: boolean): void {
  const way = pixels[start - 1]
  if (way === 0) return
  for (let x = 0; x < row; x++) {
    const at = start + x
    const left = x < channels ? 0 : pixels[at - channels]!
    const up = isFirst ? 0 : pixels[at - row - 1]!
    const corner = isFirst || x < channels ? 0 : pixels[at - row - 1 - channels]!
    pixels[at] = pixels[at]! + (way === 1 ? left : way === 2 ? up : way === 3 ? (left + up) >> 1 : closest(left, up, corner))
  }
}

function closest(left: number, up: number, corner: number): number {
  const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)]
  return a <= b && a <= c ? left : b <= c ? up : corner
}

/** How much of a part differs between two pictures, and between which rows. Null when they look the same. */
export function differenceIn(a: Picture, partA: Part, b: Picture, partB: Part): Difference | null {
  const [insideA, insideB] = [inside(a, partA), inside(b, partB)]
  const [width, height] = [Math.max(insideA.width, insideB.width), Math.max(insideA.height, insideB.height)]
  let [count, from, to] = [0, height, 0]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isInBoth = x < insideA.width && x < insideB.width && y < insideA.height && y < insideB.height
      if (isInBoth) {
        const [one, other] = [a.colorAt(insideA.x + x, insideA.y + y), b.colorAt(insideB.x + x, insideB.y + y)]
        if (Math.abs(one[0] - other[0]) <= SAME_COLOR && Math.abs(one[1] - other[1]) <= SAME_COLOR && Math.abs(one[2] - other[2]) <= SAME_COLOR) continue
      }
      count++
      from = Math.min(from, y)
      to = y + 1
    }
  }
  return count === 0 ? null : { share: count / (width * height), from: insideB.y + from, to: insideB.y + to }
}

/** The part in whole pixels, as far as the picture goes. */
function inside({ width, height }: Picture, part: Part): Part {
  const [x, y] = [Math.min(width, Math.max(0, Math.round(part.x))), Math.min(height, Math.max(0, Math.round(part.y)))]
  return { x, y, width: Math.min(width - x, Math.max(0, Math.round(part.width))), height: Math.min(height - y, Math.max(0, Math.round(part.height))) }
}
