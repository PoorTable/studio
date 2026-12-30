import type { Blueprint } from '@studio/project'
import { compose } from './packets.ts'
import { lookForm, lookRules, readLook } from './steps/look.ts'
import { problemsOf, RULES } from './writing.ts'

const NAME = 'Two by Two'

/** A small job that shows whether a model can write a look: with the real rules, in the real form, and read as the real one is. */
export function lookTrial(blueprint: Pick<Blueprint, 'label' | 'fonts' | 'lookProblems'>) {
  const file = 'look.yaml'
  const prompt = compose(`You design the look of a product: ${blueprint.label}. Write two directions that differ clearly.\n\n${RULES}`, [
    { title: 'The brief', text: `${NAME}, a habit tracker for two people. Both tick off what they did, and see each other's week. For \`screen\`, a header and a list of three habits are enough.` },
    { title: 'Rules for a direction', text: lookRules(blueprint.fonts, NAME) },
    { title: `What to write: \`${file}\``, text: lookForm(blueprint.fonts) },
  ].map((part) => ({ ...part, must: true })), Infinity)
  if ('needs' in prompt) throw new Error('Without a limit, everything fits.')
  return { file, prompt: prompt.text, problems: (text: string): string[] => problemsOf(() => readLook(text, blueprint, NAME).problems) }
}
