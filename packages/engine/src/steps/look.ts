import { COLOR_NAMES, Look, TEXT_PAIRS, toYaml, withReadableText, type Blueprint, type Direction, type LookChange } from '@studio/project'
import type { App } from '../app.ts'
import { example, parseFile, type WritingJob } from '../writing.ts'
import { answersPart } from './shared.ts'

/** Complete and usable as it is, because small models keep to an example word by word. */
export function lookExample(fonts: { name: string }[]): Look {
  const [heading, body] = [fonts[0]!.name, fonts.at(-1)!.name]
  return {
    directions: [
      {
        name: 'Morning paper', idea: 'Calm and typographic, like a well-set newspaper', productName: 'Cantabile', voice: ['warm', 'to the point'],
        colors: {
          background: '#fbf9f4', surface: '#ffffff', text: '#1d1a16', 'text-muted': '#5a534a', border: '#d9d2c5', primary: '#7a2e1d', 'on-primary': '#ffffff',
          accent: '#2f5d50', 'on-accent': '#ffffff', danger: '#a11b1b', 'on-danger': '#ffffff', success: '#246238', focus: '#1f5fbf',
        },
        fonts: { heading, body }, corners: 'sharp', density: 'airy',
      },
      {
        name: 'Evening stage', idea: 'Dark and close, like the hall before a concert', productName: 'Cantabile', voice: ['lively'],
        colors: {
          background: '#14121c', surface: '#1f1c2a', text: '#f5f2ff', 'text-muted': '#c0b9d6', border: '#3a3550', primary: '#ffc857', 'on-primary': '#1d1700',
          accent: '#9ad1ff', 'on-accent': '#06263d', danger: '#ff9b9b', 'on-danger': '#3a0000', success: '#8fe0a8', focus: '#ffc857',
        },
        fonts: { heading: body, body }, corners: 'round', density: 'normal',
      },
    ],
    screen: [
      { part: 'header', links: ['Home', 'Rehearsals'] },
      { part: 'hero', title: 'Sing with us', text: 'Every Tuesday at seven.', button: 'Write to us' },
      { part: 'list', title: 'Next rehearsals', items: [{ title: 'Tuesday 12 January', note: 'Parish hall' }] },
      { part: 'footer', text: 'Cantabile choir' },
    ],
  }
}

const PARTS = `\`screen\` is the most important page of the product with real words, made of 2 to 8 of these parts:
- header: links (up to 5)
- hero: title, text, button (may be left out)
- cards: items (1 to 6) with title and text
- list: title, items (1 to 8) with title, note (may be left out) and done (true or false, may be left out)
- form: title, fields (1 to 5 labels), button
- text: title, text
- footer: text`

export function lookRules(fonts: Blueprint['fonts'], name: string | null): string {
  return [
    `- Colors are written like #1a2b3c. All of these are needed: ${COLOR_NAMES.join(', ')}.`,
    `- These pairs need a contrast of at least 4.5 to 1: ${TEXT_PAIRS.map(([on, under]) => `${on} on ${under}`).join(', ')}.`,
    `- Fonts come only from this list:\n${fonts.map(({ name, use }) => `  - ${name}: ${use}`).join('\n')}`,
    '- corners: sharp, soft or round. density: airy, normal or compact. voice: 1 to 4 words or short phrases.',
    `- ${name ? `The product is called “${name}”. Use exactly this as \`productName\`.` : 'Find a fitting `productName`.'}`,
    '- Keep to a name, logo, colors, fonts or designs that the user already has, and fill in only what is missing.',
  ].join('\n')
}

export function lookForm(fonts: Blueprint['fonts']): string {
  return `In this form. This example is about something else:\n\n${example(lookExample(fonts))}\n\n\`screen\` stands in the file once, after all directions and never inside one: every direction is shown on the same screen. ${PARTS}`
}

/** Reads `look.yaml` and puts right what Studio can work out itself. `problems` is what the model has to do again. */
export function readLook(text: string, { lookProblems }: Pick<Blueprint, 'lookProblems'>, name: string | null, approved: Direction | null = null): { look: Look; changed: LookChange[]; problems: string[] } {
  const written = parseFile(Look, text, 'look.yaml')
  const readable = (approved ? withApproved(approved, written.directions) : written.directions).map((each) => ({ each, ...withReadableText(each.colors) }))
  const directions = readable.map(({ each, colors }) => ({ ...each, colors }))
  const names = directions.map((each) => each.name)
  return {
    look: { ...written, directions },
    changed: readable.flatMap(({ changed }, direction) => changed.map((change) => ({ direction, ...change }))),
    problems: [
      ...directions.flatMap((each) => lookProblems(each).map((problem) => `${each.name}: ${problem}`)),
      ...directions.filter(({ productName }) => name && productName !== name).map((each) => `${each.name}: productName has to be “${name}”.`),
      ...(new Set(names).size < names.length ? ['Two directions have the same name.'] : []),
    ],
  }
}

export async function lookJob({ record, options }: App): Promise<WritingJob> {
  const { brief, look, comments, direction, plan, architecture } = record
  const { fonts } = options.blueprint
  const isAgain = direction !== null
  const added = isAgain ? plan!.tasks.filter(({ id }) => record.tasks.some(({ task, evidence }) => task.id === id && !evidence)).flatMap(({ components }) => components) : []
  return {
    intro: `You design the look of a product: ${options.blueprint.label}. Write ${isAgain ? 'the approved direction and one or two others' : 'two or three directions that differ clearly'}, all shown on the same page. The user picks one, and Studio turns it into the real thing.`,
    parts: [
      { title: 'The brief', from: 'the user', text: toYaml({ ...brief, requirements: brief!.requirements.map(({ title, text }) => ({ title, text })), assumptions: undefined }), must: true },
      answersPart(record),
      ...(isAgain ? [{ title: 'The approved direction', from: 'the user', text: toYaml(direction), must: true },
        { title: 'What is new', from: 'the plan', text: `The change needs these new shared components: ${added.join(', ')}. Show on the page where they appear. Modules: ${architecture!.modules.map(({ name }) => name).join(', ')}.`, must: true }] : []),
      { title: 'What the user said about the last directions', from: 'the user', text: comments.join('\n'), must: true },
      { title: 'The last directions', from: 'an agent', text: comments.length > 0 && look ? toYaml(look.proposal) : '' },
      { title: 'Rules for a direction', must: true, text: lookRules(fonts, brief!.name) },
    ],
    files: [{ path: 'look.yaml', form: lookForm(fonts) }],
    commit: null,
    async use([text]) {
      const { problems, look, changed } = readLook(text!, options.blueprint, brief!.name, direction)
      return problems.length > 0 ? { problems } : [{ is: 'look-proposed', look, changed }]
    },
  }
}

/** What the user has approved comes first and stays exactly as it is, whatever the agent made of it. */
function withApproved(approved: Direction, written: Direction[]): Direction[] {
  return [approved, ...written.filter(({ name }) => name !== approved.name)].slice(0, 3)
}
