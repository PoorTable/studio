import { LessonDraft, type CheckName } from '@studio/project'
import type { App } from '../app.ts'
import { librariesAt } from '../hints.ts'
import { nameOf } from '../policy.ts'
import { example, parseFile, type WritingJob } from '../writing.ts'

export const LESSON_EXAMPLE = { title: 'A form that saves needs its own error text', text: 'When a server action refuses a form, return the message and show it next to the field. Throwing an error shows the general error page instead, and tests that look for the message fail.' }

/** Enough to see what went wrong, also for a model that takes in little. */
const LONGEST_FAILURE = 3000

/** Writes down what fixed a failure, for the next task in any app. Finished work never depends on it. */
export async function lessonJob({ record, options, repository }: App): Promise<WritingJob> {
  const { problems, failed, passed, check, model } = record.lesson!.fixed
  const { knowledge } = options
  const closest = knowledge.closest(problems.join('\n'), record.id)
  const { direction, brief, commit } = record
  const forbidden = [brief?.name, direction?.productName, ...Object.values(direction?.colors ?? {}), ...Object.values(direction?.fonts ?? {})].filter((word) => word != null)
  return {
    intro: `A part of a product (${options.blueprint.label}) first failed a check and then passed it. Write down what others can learn from this for a different product.`,
    parts: [
      { title: 'What failed', from: 'the checks', text: problems.join('\n').slice(0, LONGEST_FAILURE), must: true },
      { title: 'Lessons that exist', from: 'earlier work', text: closest.map(({ id, title, text }) => `${id}: ${title}\n${text}`).join('\n\n') },
      { title: 'What was changed until it passed', from: 'an agent', text: await repository.difference(failed, passed) },
    ],
    files: [{
      path: 'lesson.yaml',
      form: `${example(LESSON_EXAMPLE)}\n\nAt most 200 words: what goes wrong, why, and what to do instead. Nothing about this product: not its name, its colors, its fonts or what it's for.${closest.length > 0 ? `\n\nIf a lesson that exists says this already, write only its number:\n\n${example({ coveredBy: closest[0]!.id })}` : ''}`,
    }],
    commit: null,
    async use([text]) {
      const draft = parseFile(LessonDraft, text!, 'lesson.yaml')
      if ('coveredBy' in draft) {
        if (closest.some(({ id }) => id === draft.coveredBy)) return [{ is: 'lesson-ended', saved: null, detail: `${draft.coveredBy} says it already.` }]
        return { problems: [`There is no lesson ${draft.coveredBy}. Write a new one.`] }
      }
      const result = knowledge.save(draft, { app: record.id, job: 'build', check: check as CheckName | null, model: nameOf(model), libraries: await librariesAt(repository, commit!) }, forbidden)
      return 'saved' in result ? [{ is: 'lesson-ended', saved: result.saved.title, detail: '' }] : { problems: [result.refused] }
    },
  }
}
