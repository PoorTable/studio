// @ts-check
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const TOKENS = 'studio/design/tokens.json'
export const CSS = 'src/ui/tokens.css'

/** @typedef {{ name: string, value: string, phone?: string }} Variable */

/**
 * Turns design tokens into CSS variables: `color.primary` becomes `--color-primary`.
 * The format is described at https://www.designtokens.org/tr/2025.10/format/
 * @param {object} tokens
 * @param {string} selector
 */
export function toCss(tokens, selector = ':root') {
  const variables = collect(tokens, [], undefined)
  const wide = variables.filter(({ phone }) => phone !== undefined)
  return [
    `/* Made from ${TOKENS} by \`npm run tokens\`. Change that file, not this one. */`,
    block(selector, variables.map(({ name, value, phone }) => `${name}: ${phone ?? value};`)),
    '@media (min-width: 48rem) {',
    block(selector, wide.map(({ name, value }) => `${name}: ${value};`), '  '),
    '}',
    '',
  ].join('\n')
}

/** @param {string} selector @param {string[]} lines */
function block(selector, lines, indent = '') {
  return [`${indent}${selector} {`, ...lines.map((line) => `${indent}  ${line}`), `${indent}}`].join('\n')
}

/**
 * @param {any} group
 * @param {string[]} path
 * @param {string | undefined} type
 * @returns {Variable[]}
 */
function collect(group, path, type) {
  const ownType = group.$type ?? type
  if ('$value' in group) {
    const phone = group.$extensions?.['studio.phone']
    return [{ name: `--${path.join('-')}`, value: css(group.$value, ownType, path), ...(phone && { phone: css(phone, ownType, path) }) }]
  }
  return Object.entries(group)
    .filter(([name]) => !name.startsWith('$'))
    .flatMap(([name, child]) => collect(child, [...path, name], ownType))
}

/** @param {any} value @param {string | undefined} type @param {string[]} path @returns {string} */
function css(value, type, path) {
  if (typeof value === 'string' && value.startsWith('{')) return `var(--${value.slice(1, -1).replaceAll('.', '-')})`
  switch (type) {
    case 'color': return value.alpha === undefined || value.alpha === 1 ? value.hex : `rgb(from ${value.hex} r g b / ${value.alpha})`
    case 'dimension':
    case 'duration': return `${value.value}${value.unit}`
    case 'fontFamily': return [value].flat().map((/** @type {string} */ name) => (/^[a-z-]+$/.test(name) ? name : `'${name}'`)).join(', ')
    // Letter spacing grows with the text, and the format has no unit for that.
    case 'number': return path[0] === 'tracking' ? `${value}em` : String(value)
    case 'fontWeight': return String(value)
    case 'shadow': return [value.offsetX, value.offsetY, value.blur, value.spread].map((each) => css(each, 'dimension', path)).concat(css(value.color, 'color', path)).join(' ')
    default: throw new Error(`${path.join('.')} in ${TOKENS} has the type ${type}, which scripts/tokens.js doesn't know.`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(CSS, toCss(JSON.parse(readFileSync(TOKENS, 'utf8'))))
}
