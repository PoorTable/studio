import { z } from 'zod'

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a color like #1a2b3c.')
const words = z.string().trim().min(1).max(200)

/** The colors every project has. Components and features use only these names. */
export const COLOR_NAMES = [
  'background', 'surface', 'text', 'text-muted', 'border',
  'primary', 'on-primary', 'accent', 'on-accent', 'danger', 'on-danger', 'success', 'focus',
] as const
export type ColorName = (typeof COLOR_NAMES)[number]

/** Text on background. Each pair needs a contrast of 4.5 to 1. */
export const TEXT_PAIRS: [ColorName, ColorName][] = [
  ['text', 'background'], ['text', 'surface'], ['text-muted', 'background'], ['text-muted', 'surface'],
  ['on-primary', 'primary'], ['on-accent', 'accent'], ['on-danger', 'danger'], ['danger', 'background'], ['success', 'background'],
]

/** One direction for the look. An agent writes these few choices, and Studio works out the full `tokens.json`. */
export const Direction = z.strictObject({
  name: words,
  /** One sentence that says what makes this direction different. */
  idea: words,
  /** The product's name. Kept as it is when the user already has one. */
  productName: words,
  voice: z.array(words).min(1).max(4),
  colors: z.record(z.enum(COLOR_NAMES), color),
  /** Names from the blueprint's list, which are all free to use and come with it. */
  fonts: z.strictObject({ heading: words, body: words }),
  corners: z.enum(['sharp', 'soft', 'round']),
  density: z.enum(['airy', 'normal', 'compact']),
})
export type Direction = z.infer<typeof Direction>

/** One part of the key screen, made from the shared components. */
export const ScreenPart = z.discriminatedUnion('part', [
  z.strictObject({ part: z.literal('header'), links: z.array(words).max(5) }),
  z.strictObject({ part: z.literal('hero'), title: words, text: words, button: words.optional() }),
  z.strictObject({ part: z.literal('cards'), items: z.array(z.strictObject({ title: words, text: words })).min(1).max(6) }),
  z.strictObject({ part: z.literal('list'), title: words, items: z.array(z.strictObject({ title: words, note: words.optional(), done: z.boolean().optional() })).min(1).max(8) }),
  z.strictObject({ part: z.literal('form'), title: words, fields: z.array(words).min(1).max(5), button: words }),
  z.strictObject({ part: z.literal('text'), title: words, text: z.string().trim().min(1).max(800) }),
  z.strictObject({ part: z.literal('footer'), text: words }),
])
export type ScreenPart = z.infer<typeof ScreenPart>

/** What the agent writes to `look.yaml`: the directions, and the one key screen that shows them all. */
export const Look = z.strictObject({
  directions: z.array(Direction).min(2).max(3),
  screen: z.array(ScreenPart).min(2).max(8),
})
export type Look = z.infer<typeof Look>
