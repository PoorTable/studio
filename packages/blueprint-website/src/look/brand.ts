import type { Direction } from '@studio/project'
import { readFile } from 'node:fs/promises'
import { fontFolder, fontNamed } from './fonts.ts'
import { markFor, type Shape } from './mark.ts'

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
const inXml = (text: string) => oneLine(text).replace(/[&<>"']/g, (sign) => `&#${sign.codePointAt(0)};`)

/** What the `Logo` component reads. */
export const brandFile = (direction: Direction) => ({ name: oneLine(direction.productName), mark: markFor(direction) })

export function iconSvg(direction: Direction): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 36 36">${paths(direction)}</svg>\n`
}

/** The logo for use outside the site. Holds its font, so it looks the same everywhere. */
export async function logoSvg(direction: Direction): Promise<string> {
  const font = fontNamed(direction.fonts.heading)!
  const { weight, tracking, scale } = font.heading
  const file = font.folder === 'dm-mono' ? `latin-${weight}.woff2` : 'latin.woff2'
  const data = (await readFile(`${fontFolder(font)}/${file}`)).toString('base64')
  const size = 26 * scale
  const name = oneLine(direction.productName)
  const width = Math.ceil(44 + [...name].length * size * (font.fallback.includes('monospace') ? 0.62 : 0.6))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 32" role="img" aria-label="${inXml(name)}">
<style>@font-face{font-family:logo;font-weight:${font.folder === 'dm-mono' ? weight : '100 900'};src:url(data:font/woff2;base64,${data}) format("woff2")}</style>
${paths(direction)}
<text x="42" y="16" dominant-baseline="central" fill="${direction.colors.text}" font-family="logo" font-size="${size}" font-weight="${weight}" letter-spacing="${tracking}em">${inXml(name)}</text>
</svg>
`
}

export function brandGuide(direction: Direction): string {
  const { productName, voice, fonts } = direction
  return `# ${oneLine(productName)}

${oneLine(direction.idea)}

## Voice

${voice.map((line) => `- ${oneLine(line)}`).join('\n')}

## Logo

The logo is the mark and the name next to it, in ${fonts.heading}. On the site it comes from the \`Logo\` component, everywhere else from \`logo.svg\` in this folder.

- Leave at least half the height of the mark empty on every side.
- Don't make it less than 20 pixels high. Below that, use the mark alone: \`src/app/icon.svg\`.
- Put it on the background color (${direction.colors.background}) or the surface color (${direction.colors.surface}).
- Don't stretch it, turn it, recolor it, or set the name in another font.

## Colors, type and spacing

They're in \`tokens.json\`, next to this file. The site reads them from \`src/ui/tokens.css\`, which \`npm run tokens\` makes from it.

- Headings: ${fonts.heading}
- Text: ${fonts.body}
`
}

const paths = ({ colors, ...direction }: Direction) =>
  markFor({ colors, ...direction }).map(({ d, color }: Shape) => `<path fill="${colors[color]}" d="${d}"/>`).join('')
