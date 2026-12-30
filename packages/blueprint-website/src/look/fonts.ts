import { join } from 'node:path'


/** A font that comes with the blueprint, in `fonts/<folder>`. */
export interface Font {
  name: string
  use: string
  folder: string
  /** What the browser shows until it has loaded. */
  fallback: string[]
  heading: {
    weight: number
    /** Letter spacing, in parts of the text size. */
    tracking: number
    lineHeight: number
    /** Some fonts look larger or wider than others at the same size. */
    scale: number
  }
  /** Weights for running text and for emphasis in it. Null for a font that is only good for headings. */
  body: { weight: number; strong: number } | null
}

const SERIF = ['Georgia', 'serif']
const SANS = ['Helvetica Neue', 'Arial', 'sans-serif']

export const FONTS: Font[] = [
  {
    name: 'Fraunces', folder: 'fraunces', fallback: SERIF,
    use: 'Headings. Warm, old-fashioned serif with soft curves: food, crafts, family. Latin letters.',
    heading: { weight: 600, tracking: -0.025, lineHeight: 1.05, scale: 1 }, body: null,
  },
  {
    name: 'Bodoni Moda', folder: 'bodoni-moda', fallback: SERIF,
    use: 'Headings. Thin and thick strokes in sharp contrast: fashion, art, events. Latin letters.',
    heading: { weight: 500, tracking: -0.02, lineHeight: 1.05, scale: 1.06 }, body: null,
  },
  {
    name: 'Source Serif 4', folder: 'source-serif-4', fallback: SERIF,
    use: 'Headings and long texts. Quiet book serif: writing, science, law. Latin, Cyrillic and Greek letters.',
    heading: { weight: 600, tracking: -0.02, lineHeight: 1.1, scale: 0.98 }, body: { weight: 400, strong: 650 },
  },
  {
    name: 'Bitter', folder: 'bitter', fallback: SERIF,
    use: 'Headings and texts. Sturdy serif with square ends: workshops, clubs, local news. Latin and Cyrillic letters.',
    heading: { weight: 700, tracking: -0.02, lineHeight: 1.1, scale: 0.92 }, body: { weight: 400, strong: 700 },
  },
  {
    name: 'Instrument Sans', folder: 'instrument-sans', fallback: SANS,
    use: 'Headings and texts. Crisp and modern without being cold: tools, services, studios. Latin letters.',
    heading: { weight: 650, tracking: -0.03, lineHeight: 1.06, scale: 1 }, body: { weight: 400, strong: 650 },
  },
  {
    name: 'Bricolage Grotesque', folder: 'bricolage-grotesque', fallback: SANS,
    use: 'Headings. Lively, slightly odd shapes with a handmade feel: culture, communities, shops. Latin letters.',
    heading: { weight: 700, tracking: -0.03, lineHeight: 1, scale: 1.04 }, body: null,
  },
  {
    name: 'Archivo', folder: 'archivo', fallback: SANS,
    use: 'Headings and texts. Strong newspaper sans, loud when large: sport, news, campaigns. Latin letters.',
    heading: { weight: 800, tracking: -0.035, lineHeight: 1, scale: 1 }, body: { weight: 400, strong: 700 },
  },
  {
    name: 'Nunito', folder: 'nunito', fallback: ['Trebuchet MS', ...SANS],
    use: 'Headings and texts. Round and friendly: children, homes, health, habits. Latin and Cyrillic letters.',
    heading: { weight: 800, tracking: -0.02, lineHeight: 1.08, scale: 1 }, body: { weight: 500, strong: 800 },
  },
  {
    name: 'Outfit', folder: 'outfit', fallback: ['Century Gothic', ...SANS],
    use: 'Headings and short texts. Built from circles and straight lines, calm: evenings, travel, design. Latin letters.',
    heading: { weight: 500, tracking: -0.02, lineHeight: 1.08, scale: 1 }, body: { weight: 350, strong: 600 },
  },
  {
    name: 'Big Shoulders', folder: 'big-shoulders', fallback: ['Arial Narrow', ...SANS],
    use: 'Headings. Tall and narrow like a poster: concerts, gyms, food trucks. Latin letters.',
    heading: { weight: 800, tracking: -0.01, lineHeight: 0.95, scale: 1.4 }, body: null,
  },
  {
    name: 'DM Mono', folder: 'dm-mono', fallback: ['Courier New', 'monospace'],
    use: 'Headings and short texts. Every letter equally wide, like a notebook or a receipt: logs, lists, technical things. Latin letters.',
    heading: { weight: 500, tracking: -0.055, lineHeight: 1.12, scale: 0.86 }, body: { weight: 400, strong: 500 },
  },
  {
    name: 'Atkinson Hyperlegible Next', folder: 'atkinson-hyperlegible-next', fallback: SANS,
    use: 'Headings and texts. Letters that are hard to mix up, very easy to read: public services, older readers. Latin letters.',
    heading: { weight: 700, tracking: -0.02, lineHeight: 1.1, scale: 1 }, body: { weight: 400, strong: 700 },
  },
]

export const fontNamed = (name: string) => FONTS.find((font) => font.name === name)
export const fontFolder = ({ folder }: Font) => join(import.meta.dirname, '../../fonts', folder)
