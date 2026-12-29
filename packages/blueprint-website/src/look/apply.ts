import type { Direction, Look } from '@studio/project'
import { cp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { folderIn, writePlain } from '../project-files.ts'
import { STARTER } from '../starter.ts'
import { brandFile, brandGuide, iconSvg, logoSvg } from './brand.ts'
import { fontFolder, fontNamed, type Font } from './fonts.ts'
import { tokensFor, type Tokens } from './tokens.ts'

/** The project turns its tokens into CSS itself, and Studio uses the same script so that both agree. */
const { toCss } = await import(pathToFileURL(join(STARTER, 'scripts/tokens.js')).href) as { toCss(tokens: Tokens, selector?: string): string }

const TEMPLATES = join(import.meta.dirname, '../../look')
const LOOK_PAGES = 'studio-look'

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

export async function applyLook(folder: string, direction: Direction): Promise<void> {
  const tokens = tokensFor(direction)
  const design = await folderIn(folder, 'studio/design')
  await writePlain(join(design, 'tokens.json'), json(tokens))
  await writePlain(join(design, 'brand.md'), brandGuide(direction))
  await writePlain(join(design, 'logo.svg'), await logoSvg(direction))
  await writePlain(join(await folderIn(folder, 'src/app'), 'icon.svg'), iconSvg(direction))
  const ui = await folderIn(folder, 'src/ui')
  await writePlain(join(ui, 'brand.json'), json(brandFile(direction)))
  await writePlain(join(ui, 'tokens.css'), toCss(tokens))
  await writePlain(join(ui, 'fonts.css'), await copyFonts(join(ui, 'fonts'), [direction], './fonts'))
}

/**
 * Shows the key screen once for each direction, at `/studio-look/1` and so on. Each page brings its
 * own tokens, and the components are the real ones. Replaces the layout, so this is only for a
 * copy that is thrown away.
 */
export async function addLookPages(copy: string, { directions, screen }: Look): Promise<string[]> {
  const app = await folderIn(copy, 'src/app')
  const pages = join(app, LOOK_PAGES)
  await rm(pages, { recursive: true, force: true })
  await writePlain(join(app, 'layout.tsx'), await readFile(join(TEMPLATES, 'layout.tsx'), 'utf8'))
  await cp(join(TEMPLATES, LOOK_PAGES), pages, { recursive: true })
  await writePlain(join(pages, 'look.json'), json({ screen, directions: directions.map((direction) => ({ name: direction.name, brand: brandFile(direction) })) }))
  await writePlain(join(pages, 'look.css'), [
    await copyFonts(join(pages, 'fonts'), directions, './fonts'),
    ...directions.map((direction, index) => toCss(tokensFor(direction), `:root:has([data-look='${index + 1}'])`)),
    '[data-look] { display: contents; }\n',
  ].join('\n'))
  return directions.map((_, index) => `/${LOOK_PAGES}/${index + 1}`)
}

/** Copies the fonts of these directions with their licences, and returns the CSS that loads them. */
async function copyFonts(target: string, directions: Direction[], from: string): Promise<string> {
  const fonts = new Set(directions.flatMap(({ fonts: { heading, body } }) => [heading, body]).map((name) => fontNamed(name) as Font))
  await rm(target, { recursive: true, force: true })
  for (const font of fonts) await cp(fontFolder(font), join(target, font.folder), { recursive: true })
  return `${[...fonts].map(({ folder }) => `@import '${from}/${folder}/font.css';`).join('\n')}\n`
}
