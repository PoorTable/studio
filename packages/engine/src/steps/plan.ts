import { Architecture, Plan, toYaml } from '@studio/project'
import type { App } from '../app.ts'
import { hintsFor } from '../hints.ts'
import type { JobStep } from '../next.ts'
import { openCriteria, planProblems, requirementsWith } from '../rules.ts'
import { example, limitFor, parseFile, type WritingJob } from '../writing.ts'
import { componentsPart } from './shared.ts'

export const PLAN_EXAMPLE = {
  tasks: [{
    id: 'T1', title: 'Ask about joining', module: 'messages', criteria: ['R1.1', 'R1.2'],
    details: 'A form on the home page with name, email address and text. Saves each message with the time. Shows errors next to the fields, and a confirmation in place of the form.',
    files: ['src/app/page.tsx'],
    names: [{ role: 'textbox', name: 'Email address', page: '/' }, { role: 'button', name: 'Send', page: '/' }],
    dependsOn: [], packages: [], components: [],
  }],
}
export const ARCHITECTURE_EXAMPLE = { modules: [{ name: 'messages', purpose: 'Takes and keeps messages from visitors', uses: [] }] }

export async function planJob(app: App, step: JobStep): Promise<WritingJob> {
  const { record, options, repository } = app
  const { request, before, architecture, direction } = record
  const [commit, brief] = [record.commit!, record.brief!]
  const needed = openCriteria(before, brief)
  const wanted = requirementsWith(brief, needed.map(({ id }) => id))
  const components = await options.blueprint.components(repository.folder)
  const dropped = before?.requirements.filter(({ id }) => !brief.requirements.some((each) => each.id === id)) ?? []
  const firstNumber = Math.max(0, ...record.tasks.map(({ task }) => Number(task.id.slice(1)))) + 1
  return {
    intro: `You plan how a product is built: ${options.blueprint.label}. Split the work into small tasks. Each one is built by someone who sees nothing but that task, and the tasks are done in order.`,
    parts: [
      { title: 'What has to work afterwards', from: 'the user', text: toYaml(wanted), must: true },
      ...(request === null ? [] : [
        { title: 'The change that was asked for', from: 'the user', text: request, must: true },
        { title: 'What is taken out', from: 'the user', text: dropped.map(({ id, title, text }) => `${id} ${title}: ${text}`).join('\n'), must: true },
      ]),
      { title: 'The modules that exist', from: 'the project', text: architecture ? toYaml(architecture) : '', must: true },
      { title: 'Pages and data', from: 'the user', text: toYaml({ summary: brief.summary, pages: brief.pages, data: brief.data }), must: true },
      {
        title: 'Rules for the plan', must: true,
        text: [
          `- Each of these criteria is in exactly one task: ${needed.map(({ id }) => id).join(', ')}. The criteria of one requirement stay together in one task.`,
          '- A task has at most 5 criteria and changes at most 6 files outside its module.',
          `- Number the tasks from T${firstNumber}. A task may depend only on tasks before it in this file.`,
          '- A module is one folder, `src/features/<name>`. It may use another one only through its public file, only if `uses` says so, and never in a circle.',
          ...(architecture ? ['- Keep every module that exists, and add new ones only if none fits.'] : []),
          '- `files` lists the pages outside the module that the task adds or changes, all under `src/app/`. A `route.ts` counts only when it is listed here with its exact path.',
          '- `names` lists the role, the exact name and the page of everything that a test has to find: buttons, links, fields, headings. The tests and the screens are written separately and agree only on these.',
          '- Use the shared components that exist. List a new one under `components`, or a package from the npm registry under `packages`, only if there is no way around it.',
          '- `details` says everything the builder has to know, including what happens when something goes wrong.',
          `- The look${direction ? ` (“${direction.name}”)` : ''} is decided. Don't plan colors, fonts or sizes.`,
        ].join('\n'),
      },
      componentsPart(components),
      { title: 'Rules of the project', text: options.blueprint.rules },
    ],
    files: [
      { path: 'plan.yaml', form: `The new tasks in this form. This example is about something else:\n\n${example(PLAN_EXAMPLE)}` },
      { path: 'architecture.yaml', form: `All modules in this form. Names use small letters, digits and dashes:\n\n${example(ARCHITECTURE_EXAMPLE)}` },
    ],
    commit,
    hints: await hintsFor(app, step, commit, wanted.map(({ title, text }) => `${title}: ${text}`).join('\n'), await limitFor(app, step)),
    async use([planText, architectureText]) {
      const written = { plan: parseFile(Plan, planText!, 'plan.yaml'), architecture: parseFile(Architecture, architectureText!, 'architecture.yaml') }
      const problems = planProblems(written.plan, written.architecture, {
        needed, modules: architecture?.modules.map(({ name }) => name) ?? [], tasks: record.tasks.map(({ task }) => task.id), components: components.map(({ name }) => name),
      })
      if (problems.length > 0) return { problems }
      const added = written.plan.tasks.map(({ id }) => id)
      const plan = { tasks: [...record.plan?.tasks ?? [], ...written.plan.tasks] }
      const saved = await repository.write({
        parent: commit, name: 'plan', message: added.length === 1 ? `Plan ${added[0]}` : `Plan ${added[0]} to ${added.at(-1)}`,
        files: new Map([['studio/plan.yaml', Buffer.from(toYaml(plan))], ['studio/architecture.yaml', Buffer.from(toYaml(written.architecture))]]),
      })
      return [{ is: 'planned', plan, architecture: written.architecture, added, commit: saved }]
    },
  }
}
