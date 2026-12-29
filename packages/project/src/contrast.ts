import { TEXT_PAIRS, type ColorName, type Direction } from './look.ts'

/** What text needs to be easy to read, as WCAG 2 asks for at level AA. */
export const TEXT_CONTRAST = 4.5

/** How much two colors differ in brightness, from 1 to 21, as WCAG 2 defines it. */
export function contrast(a: string, b: string): number {
  const [darker, lighter] = [luminance(a), luminance(b)].toSorted((x, y) => x - y) as [number, number]
  return (lighter + 0.05) / (darker + 0.05)
}

function luminance(hex: string): number {
  const [red, green, blue] = channels(hex).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** `#ff8000` as three parts from 0 to 1. */
export function channels(hex: string): number[] {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255)
}

/** A color that Studio moved so that its text can be read. */
export interface ColorChange { color: ColorName; from: string; to: string }
/** The same for one of several directions, by its place. */
export type LookChange = ColorChange & { direction: number }

/** The colors that are only ever used for text. The others make the look, so Studio leaves them alone. */
const FOR_TEXT_ONLY: ColorName[] = ['text', 'text-muted', 'on-primary', 'on-accent', 'on-danger']

/**
 * Makes text darker or lighter where its contrast is too low, by as little as is enough. Models can't calculate that, and Studio can.
 * A color stays as it is when it passes, and also when no lightness is enough on every background it's used on.
 */
export function withReadableText(colors: Direction['colors']): { colors: Direction['colors']; changed: ColorChange[] } {
  const changed = FOR_TEXT_ONLY.flatMap((color) => {
    const from = colors[color]
    const to = readableOn(TEXT_PAIRS.filter(([on]) => on === color).map(([, under]) => colors[under]), from)
    return to === null || to === from ? [] : [{ color, from, to }]
  })
  return { colors: { ...colors, ...Object.fromEntries(changed.map(({ color, to }) => [color, to])) }, changed }
}

/** Finer than the 256 steps that a color can show. */
const STEPS = 1000

/** The nearest lightness that is enough, or null. */
function readableOn(backgrounds: string[], color: string): string | null {
  const passes = (each: string) => backgrounds.every((background) => contrast(each, background) >= TEXT_CONTRAST)
  if (passes(color)) return color
  const parts = channels(color)
  const lightness = (Math.max(...parts) + Math.min(...parts)) / 2
  for (let step = 1; step <= STEPS; step++) {
    // Toward black or white, all three parts move by the same share of their way, which keeps the hue.
    for (const [end, room] of [[0, lightness], [1, 1 - lightness]] as const) {
      const share = step / STEPS / room
      const moved = hexOf(parts.map((part) => part + (end - part) * Math.min(1, share)))
      if (passes(moved)) return moved
    }
  }
  return null
}

const hexOf = (parts: number[]) => `#${parts.map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join('')}`
