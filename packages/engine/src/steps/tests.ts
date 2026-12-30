import { toYaml } from '@studio/project'
import type { App } from '../app.ts'
import { hintsFor } from '../hints.ts'
import type { JobStep } from '../next.ts'
import type { Options } from '../options.ts'
import { taskOf } from '../record.ts'
import type { Files } from '../repository.ts'
import { requirementOf, requirementsWith, wordsOf } from '../rules.ts'
import { limitFor, type WritingJob } from '../writing.ts'
import { notesPart } from './shared.ts'

/** The files with a task's own tests. Nobody but the tests job may change them. */
export function testFiles({ blueprint }: Options, criteria: string[]): string[] {
  return [...new Set(criteria.map(requirementOf))].map((requirement) => blueprint.checks.testFile(requirement))
}

export async function testsJob(app: App, step: JobStep): Promise<WritingJob> {
  const { record, options, repository } = app
  const [base, brief] = [record.commit!, record.brief!]
  const { task, notes } = taskOf(record, step.task!)
  const all = brief.requirements.flatMap(({ criteria }) => criteria)
  const tested = task.criteria.filter((id) => all.some((each) => each.id === id && each.test === 'browser'))
  const paths = testFiles(options, tested)
  const old = await Promise.all(paths.map(async (path) => (await repository.read(base, path))?.toString('utf8') ?? null))
  const wanted = requirementsWith(brief, tested)
  const words = wordsOf(brief, task.criteria)
  return {
    intro: `You write acceptance tests for one part of a product: ${options.blueprint.label}. The part isn't built yet. Someone else builds it afterwards and can't change your tests, so test exactly what the criteria say and nothing more. Don't build anything.`,
    parts: [
      { title: 'What the tests have to show', from: 'the user', text: toYaml(wanted), must: true },
      { title: 'The part that will be built', from: 'the plan', text: `${task.title}\n\n${task.details}`, must: true },
      { title: 'Names that the screens will use', from: 'the plan', text: task.names.map(({ role, name, page }) => `- ${role} “${name}” on ${page}`).join('\n'), must: true },
      ...notesPart(notes),
      {
        title: 'Rules for the tests', must: true,
        text: [
          `- At least one test for each of ${tested.join(', ')}. Its title starts with the number of the criterion, like “${tested[0]}: …”.`,
          '- Do what a person does, and look at what they then see. Find everything by its role and name.',
          '- Every test has to fail now, because nothing is built yet, and has to pass once the criterion is true.',
          '- Every test expects at least one thing to be there that the site does not show yet, such as a message or a new row. That something is missing, or what the address is, is not enough.',
          '- Each test brings the data it needs and works alone, in any order and more than once.',
          '- No fixed waiting times, no skipped tests, nothing about colors or sizes.',
          ...(old.some(Boolean) ? ['- Keep the tests for the other criteria that are in the file already.'] : []),
        ].join('\n'),
      },
      { title: 'Rules of the project', text: options.blueprint.rules },
    ],
    files: paths.map((path, index) => ({ path, form: `The tests for ${wanted[index]!.criteria.map(({ id }) => id).join(', ')}.${old[index] ? ' The file exists. Change it.' : ''}` })),
    commit: base,
    packages: true,
    hints: await hintsFor(app, step, base, wanted.map(({ title, text }) => `${title}: ${text}`).join('\n'), await limitFor(app, step)),
    confirmedLater: true,
    async use(texts) {
      const problems = texts.flatMap((text, index) => {
        if (text === old[index]) return [`${paths[index]} wasn't changed. Write the tests for ${wanted[index]!.criteria.map(({ id }) => id).join(', ')} there.`]
        const kept = all.map(({ id }) => id).filter((id) => names(old[index] ?? '', id))
        const own = wanted[index]!.criteria.map(({ id }) => id)
        return [...new Set([...own, ...kept])].filter((id) => !names(text, id)).map((id) => `${paths[index]}: There is no test for ${id}. Start its title with “${id}: ”.`)
      })
      if (problems.length > 0) return { problems }
      const files: Files = new Map(paths.map((path, index) => [path, Buffer.from(texts[index]!)]))
      const commit = await repository.write({ parent: base, files, message: `Tests for ${task.id}`, name: `${task.id}/tests` })
      return [{ is: 'tests-drafted', task: task.id, base, commit, words }]
    },
  }
}

/** Whether a text names this criterion, and not only `R1.10` for `R1.1`. */
function names(text: string, criterion: string): boolean {
  return new RegExp(`(?<![\\w.])${criterion.replace('.', '\\.')}(?!\\d)`).test(text)
}
