import { readFileSync } from 'node:fs'
import postcss from 'postcss'

/** Every token by its name in CSS, such as `--space-4`, with its value on a wide screen. */
export const tokens = new Map<string, string>()
postcss.parse(readFileSync('src/ui/tokens.css', 'utf8')).walkDecls((declaration) => {
  tokens.set(declaration.prop, declaration.value)
})

/** What only tokens may set, and where the token's name starts. */
const FROM_TOKENS: Record<string, string> = {
  'font-family': '--font-', 'font-size': '--size-', 'font-weight': '--weight-', 'line-height': '--line-height-', 'letter-spacing': '--tracking-',
}

const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|device-cmyk)\(/i
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i
const LENGTH = /(?<![\w#.-])[+-]?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|pt|pc|cm|mm|in|q|ex|cap|ic|lh|rlh)\b/gi
const TAKES_COLOR = /color|background|border|outline|shadow|fill|stroke|decoration|column-rule|filter|image|^--/

const NAMED_COLORS = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral '
  + 'cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred '
  + 'darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite '
  + 'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen '
  + 'lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray '
  + 'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue '
  + 'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid '
  + 'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon '
  + 'sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white '
  + 'whitesmoke yellow yellowgreen').split(' '))

/** The first color in a value that isn't a token: `#ff0000`, `rgb(…)` or `red`. */
export function foreignColor(value: string): string | undefined {
  const bare = withoutNames(value)
  const found = HEX.exec(bare)?.[0] ?? COLOR_FUNCTION.exec(bare)?.[0]
  if (found) return found.endsWith('(') ? `${found}…)` : found
  return bare.split(/[\s,/()]+/).find((word) => NAMED_COLORS.has(word.toLowerCase()))
}

/** What is wrong with one CSS declaration, whether it's in a CSS file or in a `style` prop. */
export function valueProblem(property: string, value: string): string | undefined {
  const color = TAKES_COLOR.test(property) ? foreignColor(value) : undefined
  if (color) return `${property} uses the color ${color}. Use a token: ${closestColor(property)}.`

  const prefix = FROM_TOKENS[property]
  if (prefix && !new RegExp(`^(?:var\\(${prefix}[\\w-]+\\)|inherit)$`).test(value)) {
    return `${property} is ${value}. Use a token: ${suggest(prefix, value)}.`
  }
  if (property === 'font' && value !== 'inherit') return `Set font-family, font-size and font-weight one by one, each from a token such as var(--size-body).`

  const length = withoutNames(value).match(LENGTH)?.find((each) => Number.parseFloat(each) !== 0)
  if (length) return `${property} uses the size ${length}. Use a token: ${suggest(prefixFor(property), length)}. Other sizes come from %, fr, auto, min-content or dvh.`
  return undefined
}

/** Names of variables and files aren't values. */
const withoutNames = (value: string) => value.replace(/--[\w-]+/g, '').replace(/url\([^)]*\)|"[^"]*"|'[^']*'/g, '')

function prefixFor(property: string): string {
  if (property.includes('radius')) return '--radius-'
  if (/border|outline/.test(property)) return '--line-'
  if (/^(?:max-|min-)?(?:width|inline-size)$|^flex|^grid/.test(property)) return '--width-'
  if (/^(?:max-|min-)?(?:height|block-size)$/.test(property)) return '--height-'
  return '--space-'
}

function closestColor(property: string): string {
  if (/background/.test(property)) return 'var(--color-background), var(--color-surface), var(--color-primary) or var(--color-accent)'
  if (/border|outline|rule/.test(property)) return 'var(--color-border) or var(--color-text)'
  if (/shadow/.test(property)) return 'var(--card-shadow)'
  return 'var(--color-text), var(--color-text-muted), var(--color-primary) or currentColor'
}

/** The token of a kind that comes closest to a size, and the others if none does. */
function suggest(prefix: string, value: string): string {
  const all = [...tokens].filter(([name, each]) => name.startsWith(prefix) && !each.startsWith('var(') && (prefix !== '--line-' || /px$/.test(each)))
  const wanted = pixels(value)
  if (wanted === undefined) return all.map(([name]) => `var(${name})`).join(', ')
  const distance = (each: string) => Math.abs((pixels(each) ?? Infinity) - wanted)
  const [name, size] = all.toSorted(([, a], [, b]) => distance(a) - distance(b))[0]!
  return `var(${name}), which is ${size}`
}

function pixels(value: string): number | undefined {
  const [, number, unit] = /^([+-]?[\d.]+)(px|rem|em)?$/.exec(value) ?? []
  return number === undefined ? undefined : Math.abs(Number(number)) * (unit === 'rem' || unit === 'em' ? 16 : 1)
}

/** Says when a name in `var(…)` isn't a token and isn't in `own` either. */
export function nameProblem(value: string, own: Set<string>): string | undefined {
  const unknown = [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name]) => name!).find((name) => !tokens.has(name) && !own.has(name))
  if (!unknown) return undefined
  const kind = `--${unknown.slice(2).split('-')[0]}-`
  const similar = [...tokens.keys()].filter((name) => name.startsWith(kind))
  const known = similar.length > 0 ? similar : [...new Set([...tokens.keys()].map((name) => `--${name.slice(2).split('-')[0]}-…`))]
  return `There's no token ${unknown}. There are ${known.join(', ')}.`
}
