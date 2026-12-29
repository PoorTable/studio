import { COLOR_NAMES, type Direction } from '@studio/project'
import { channels } from './contrast.ts'
import { fontNamed, type Font } from './fonts.ts'

/** A group or a token in the Design Tokens format, https://www.designtokens.org/tr/2025.10/format/ */
export interface Tokens { [name: string]: unknown }

const rounded = (value: number) => Math.round(value * 1000) / 1000
const px = (value: number) => ({ value, unit: 'px' })
const rem = (value: number) => ({ value: rounded(value), unit: 'rem' })
const group = (type: string, values: Record<string, unknown>): Tokens =>
  ({ $type: type, ...Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { $value: value }])) })
const alias = (type: 'color' | 'space', name: string | number) => ({ $type: type === 'color' ? 'color' : 'dimension', $value: `{${type}.${name}}` })
const length = (value: number) => ({ $type: 'dimension', $value: px(value) })
const spaceAt = (step: number) => (step === 0 ? length(0) : alias('space', step))
/** The color of text on a filled block. */
const onTop = (fill: string) => (fill === 'primary' || fill === 'accent' ? `on-${fill}` : 'text')
const color = (hex: string, alpha?: number) =>
  ({ colorSpace: 'srgb', components: channels(hex).map(rounded), ...(alpha !== undefined && { alpha }), hex: hex.toLowerCase() })

/** In rem. The larger ones shrink on a phone, where they would push everything off the screen. */
const SPACES = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6]
const PHONE_SPACES: Record<number, number> = { 1.5: 1.25, 2: 1.5, 3: 2, 4: 2.5, 6: 4 }

/** How much air there is, and how far large text grows. */
const DENSITY = {
  airy: { space: 1.25, body: 1.125, title: 3.25, display: 5.25 },
  normal: { space: 1, body: 1.0625, title: 2.75, display: 4.5 },
  compact: { space: 0.8, body: 1, title: 2.25, display: 3.5 },
}

/**
 * What makes three families of shapes. Sharp: ruled lines, very large type, headings beside their
 * part of the page. Soft: framed cards and the logo's mark as a picture. Round: filled blocks of color.
 */
const SHAPES = {
  sharp: {
    radius: { small: 0, tick: 0, control: 0, field: 0, card: 0, row: 0 },
    line: { card: 0, 'card-top': 2, row: 1, control: 1, header: 2 },
    fill: { card: 'background', field: 'background', hero: 'background', title: 'background', side: 'background', button: 'primary' },
    inset: { card: 0, row: 0, 'row-gap': 0 },
    hero: { inset: 0, 'inset-block': 5, block: 0, gap: 6 },
    display: 1.3, art: 0, beside: false, sectionTitle: 15, shadow: 0,
  },
  soft: {
    radius: { small: 6, tick: 6, control: 9, field: 9, card: 16, row: 0 },
    line: { card: 1, 'card-top': 1, row: 1, control: 1, header: 1 },
    fill: { card: 'surface', field: 'surface', hero: 'surface', title: 'surface', side: 'surface', button: 'primary' },
    inset: { card: 5, row: 5, 'row-gap': 0 },
    hero: { inset: 7, 'inset-block': 8, block: 0, gap: 6 },
    display: 1, art: 20, beside: false, sectionTitle: 72, shadow: 0.06,
  },
  round: {
    radius: { small: 999, tick: 8, control: 999, field: 18, card: 32, row: 24 },
    line: { card: 0, 'card-top': 0, row: 0, control: 2, header: 0 },
    fill: { card: 'surface', field: 'surface', hero: 'background', title: 'primary', side: 'accent', button: 'on-accent' },
    inset: { card: 6, row: 5, 'row-gap': 2 },
    hero: { inset: 0, 'inset-block': 0, block: 6, gap: 2 },
    display: 1, art: 0, beside: true, sectionTitle: 72, shadow: 0,
  },
} as const

/** Works out everything that the components need from the few choices of a direction. */
export function tokensFor({ colors, fonts, corners, density }: Direction): Tokens {
  const heading = needFont(fonts.heading)
  const body = needFont(fonts.body)
  const { space, ...text } = DENSITY[density]
  const { radius, line, fill, inset, hero, ...shape } = SHAPES[corners]
  /** Large text shrinks on a phone. */
  const headingSize = (wide: number, phone: number) =>
    ({ $value: rem(wide * heading.heading.scale), $extensions: { 'studio.phone': rem(phone * heading.heading.scale) } })
  return {
    $description: 'Colors, type, spacing and shapes. Everything on the site takes them from here. After a change, run `npm run tokens`.',
    color: group('color', Object.fromEntries(COLOR_NAMES.map((name) => [name, color(colors[name])]))),
    font: group('fontFamily', { heading: [heading.name, ...heading.fallback], body: [body.name, ...body.fallback] }),
    weight: group('fontWeight', { heading: heading.heading.weight, body: body.body!.weight, strong: body.body!.strong }),
    tracking: group('number', { heading: heading.heading.tracking }),
    'line-height': group('number', { heading: heading.heading.lineHeight, body: density === 'compact' ? 1.5 : 1.6 }),
    size: {
      $type: 'dimension',
      small: { $value: rem(text.body * 0.875) },
      body: { $value: rem(text.body) },
      large: { $value: rem(text.body * 1.2) },
      subheading: { $value: rem(text.body * 1.25 * heading.heading.scale) },
      heading: headingSize(text.title * 0.68, text.title * 0.6),
      title: headingSize(text.title, text.title * 0.74),
      display: headingSize(text.display * shape.display, 2.75),
    },
    space: {
      $type: 'dimension',
      ...Object.fromEntries(SPACES.map((each, index) => {
        const phone = PHONE_SPACES[each]
        return [index + 1, { $value: rem(each * (each < 1 ? 1 : space)), ...(phone && { $extensions: { 'studio.phone': rem(phone * space) } }) }]
      })),
    },
    width: group('dimension', { page: rem(72), text: rem(40), card: rem(16) }),
    height: group('dimension', { control: rem(density === 'airy' ? 3.25 : 2.875) }),
    icon: group('dimension', { small: rem(1), medium: rem(1.5), large: rem(2.25) }),
    radius: group('dimension', { ...Object.fromEntries(Object.entries(radius).map(([name, value]) => [name, px(value)])), full: px(999) }),
    line: group('dimension', { thin: px(1), thick: px(2), focus: px(3), control: px(line.control), row: px(line.row), header: px(line.header) }),
    field: { background: alias('color', fill.field) },
    card: {
      background: alias('color', fill.card),
      line: length(line.card),
      'line-top': length(line['card-top']),
      'line-top-color': alias('color', line['card-top'] > line.card ? 'text' : 'border'),
      inset: spaceAt(inset.card),
      shadow: { $type: 'shadow', $value: { color: color(colors.text, shape.shadow), offsetX: px(0), offsetY: px(shape.shadow && 2), blur: px(shape.shadow && 12), spread: px(0) } },
    },
    row: { inset: spaceAt(inset.row), gap: spaceAt(inset['row-gap']) },
    section: { title: { $type: 'dimension', $value: rem(shape.sectionTitle) } },
    hero: {
      background: alias('color', fill.hero),
      inset: spaceAt(hero.inset),
      'inset-block': spaceAt(hero['inset-block']),
      gap: spaceAt(hero.gap),
      // The title and the text are two blocks. The text is beside the title, or below it when that's as wide as the page.
      'block-inset': spaceAt(hero.block),
      'title-width': { $type: 'dimension', $value: rem(shape.beside ? 36 : 72) },
      'title-background': alias('color', fill.title),
      'title-text': alias('color', onTop(fill.title)),
      'side-background': alias('color', fill.side),
      'side-text': alias('color', onTop(fill.side)),
      button: alias('color', fill.button),
      'button-text': alias('color', fill.button === 'primary' ? 'on-primary' : 'accent'),
      art: { $type: 'dimension', $value: rem(shape.art), $extensions: { 'studio.phone': rem(0) } },
    },
    time: group('duration', { quick: { value: 150, unit: 'ms' } }),
  }
}

function needFont(name: string): Font {
  const font = fontNamed(name)
  if (!font) throw new Error(`There's no font called "${name}".`)
  return font
}
