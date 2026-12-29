import { toYaml, Verdict } from '@studio/project'
import type { App } from '../app.ts'
import type { Happening } from '../events.ts'
import type { JobStep } from '../next.ts'
import { TEST_IS_RIGHT, TEST_IS_WRONG, taskOf } from '../record.ts'
import { example, parseFile, type WritingJob } from '../writing.ts'
import { requirementsWith } from './shared.ts'
import { testFiles } from './tests.ts'

export const VERDICT_EXAMPLE = { verdict: 'test-is-wrong', reason: 'The brief wants the newest message first. The test expects the oldest first.' }

/** A fresh job compares the tests with the brief. It decides nothing but whether they are written again or stay. */
export async function disputeJob({ record, options, repository }: App, step: JobStep): Promise<WritingJob> {
  const { task, dispute, refused, tests } = taskOf(record, step.task!)
  const paths = testFiles(options, task.criteria)
  const texts = tests ? await Promise.all(paths.map(async (path) => `// ${path}\n${(await repository.read(tests.commit, path))?.toString('utf8') ?? ''}`)) : []
  return {
    intro: `Whoever builds one part of a product (${options.blueprint.label}) says that a test contradicts the brief. Compare the two and say who is right. Only the brief counts, not how hard something is to build. Don't change anything.`,
    parts: [
      { title: 'The brief for this part', from: 'the user', text: toYaml(requirementsWith(record.brief!, task.criteria)), must: true },
      { title: 'The tests', from: 'an agent', text: texts.join('\n\n'), must: true },
      { title: 'What the builder says', from: 'an agent', text: dispute ?? '', must: true },
      { title: 'What the tests reported', from: 'the checks', text: refused?.problems.join('\n') ?? '' },
    ],
    files: [{ path: 'verdict.yaml', form: `${example(VERDICT_EXAMPLE)}\n\n\`verdict\` is one of:\n- test-is-right: the test asks for what the brief says\n- test-is-wrong: the test asks for something else, or for more\n- unclear: the brief can be read both ways` }],
    commit: null,
    async use([text]) {
      const verdict = parseFile(Verdict, text!, 'verdict.yaml')
      const events: Happening[] = [{ is: 'verdict', task: task.id, verdict }]
      if (verdict.verdict !== 'unclear') return events
      const question = `The brief can be read in two ways for “${task.title}”: ${verdict.reason}\nThe builder says: ${dispute!.slice(0, 400)}\nWhat did you mean? You can also say it in your own words.`
      return [...events, { is: 'stuck', task: task.id, about: 'dispute', question, choices: [TEST_IS_RIGHT, TEST_IS_WRONG] }]
    },
  }
}
