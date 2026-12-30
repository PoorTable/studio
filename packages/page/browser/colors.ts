import type { Direction } from './types.ts'

type Rgb = [number, number, number]

const read = (color: string): Rgb => {
  const value = /^#[0-9a-f]{6}$/i.test(color) ? Number.parseInt(color.slice(1), 16) : 0x8b8b85
  return [value >> 16, (value >> 8) & 255, value & 255]
}

export function mix(color: string, other: string, share: number): string {
  const [a, b] = [read(color), read(other)]
  return `#${a.map((part, n) => Math.round(part * share + b[n]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

const strength = ([r, g, b]: Rgb) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255
export const brightness = (color: string) => {
  const [r, g, b] = read(color)
  return r * 0.3 + g * 0.59 + b * 0.11
}
export const isDark = (color: string) => brightness(color) < 128

/** A light tint of an app's look, for behind its pages. Always light enough for dark text. */
export function tintOf(colors: Pick<Direction['colors'], 'background' | 'primary'> | null | undefined): string | undefined {
  if (!colors) return undefined
  const base = strength(read(colors.background)) > 0.07 ? colors.background : colors.primary
  const [hue, saturation] = hueOf(read(base))
  return isDark(base) ? `hsl(${hue} ${Math.min(saturation, 34)}% 89%)` : `hsl(${hue} ${saturation}% 86%)`
}

function hueOf(color: Rgb): [hue: number, saturation: number] {
  const [r, g, b] = color
  const [most, least] = [Math.max(...color), Math.min(...color)]
  const range = most - least
  if (range === 0) return [0, 0]
  const sixth = most === r ? (g - b) / range : most === g ? 2 + (b - r) / range : 4 + (r - g) / range
  return [Math.round(sixth * 60 + 360) % 360, Math.round((range / (255 - Math.abs(most + least - 255))) * 100)]
}
