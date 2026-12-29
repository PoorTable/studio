import type { AppState, Message } from '@studio/project'
import { finished, HABIT_BRIEF, HABIT_PARTS, HELP, IDEA, later, oneModel, passed, PLOT_BRIEF, QUESTIONS, SETTINGS, textsOf } from './content.ts'
import { CHOIR_CHANGES, CHOIR_LOOKS, HABIT_LOOKS, lookOf, PLOT_LOOK } from './looks.ts'
import { companiesOf, projectFolder } from './studio.ts'

const talk = (...texts: [Message['from'], string][]): Message[] => texts.map(([from, text], n) => ({ from, text, at: `2026-12-29T09:0${n}:00Z` }))

function app(changes: Partial<AppState> & Pick<AppState, 'id' | 'name'>): AppState {
  const settings = changes.settings ?? SETTINGS
  return {
    step: 'questions', running: true, needsYou: false, changed: false, idea: IDEA, folder: projectFolder('twosome'), settings, sentTo: companiesOf(settings),
    waiting: null, doing: null, conversation: [], brief: null, look: null, tasks: [], preview: null, costUsd: 0.06, minutes: 0,
    ...changes,
  }
}

/** The three apps from the approved screens. */
export function usualApps(site: string): AppState[] {
  return [
    app({
      id: 'twosome', name: 'Twosome', step: 'building', needsYou: true, brief: HABIT_BRIEF, preview: `${site}/twosome`, costUsd: 1.84, minutes: 42,
      look: { proposal: lookOf(HABIT_LOOKS), changed: [], pages: HABIT_LOOKS.map((_, n) => `${site}/look/twosome/${n}`), approved: 0 },
      conversation: talk(['user', IDEA], ['studio', 'How should the site know who is ticking?'], ['user', 'Two buttons, one each'], ['studio', 'Kitchen wall it is.']),
      waiting: { for: 'help', task: 'T5', ...HELP },
      tasks: [
        ...HABIT_PARTS.slice(0, 3),
        { ...HABIT_PARTS[3]!, status: 'checking', attempt: 2, checks: passed(5), evidence: null },
        { ...later('T5', 'Missed days'), status: 'stuck' },
        later('T6', 'Month by month'),
      ],
    }),
    app({
      id: 'choir-rota', name: 'Choir rota', step: 'look', running: false, needsYou: true, idea: 'A rota for our church choir, so nobody sings every Sunday', costUsd: 0.21, minutes: 6,
      waiting: { for: 'look' }, look: { proposal: lookOf(CHOIR_LOOKS), changed: CHOIR_CHANGES, pages: CHOIR_LOOKS.map((_, n) => `${site}/look/choir-rota/${n}`), approved: null },
      conversation: talk(['user', 'A rota for our church choir, so nobody sings every Sunday'], ['studio', 'How many of each voice do you need?'], ['user', 'Two'], ['studio', 'The brief is approved. Here are three looks on a real page of your app, so what you pick is what gets built.']),
    }),
    app({
      id: 'plot-diary', name: 'Plot diary', step: 'done', running: false, idea: PLOT_BRIEF.idea, brief: PLOT_BRIEF, folder: projectFolder('plot-diary'), preview: `${site}/plot-diary`, costUsd: 2.4, minutes: 95,
      look: { proposal: lookOf([PLOT_LOOK]), changed: [], pages: [], approved: 0 },
      conversation: talk(['user', PLOT_BRIEF.idea], ['studio', 'Everything in your brief is built.']),
      tasks: [
        finished('T1', 'Beds', PLOT_BRIEF, { R1: 'beds', R4: 'beds' }, { model: 'deepseek', agentModel: 'deepseek-v4-pro', attempts: 2 }),
        finished('T2', 'Diary', PLOT_BRIEF, { R2: 'diary' }),
        finished('T3', 'Harvest', PLOT_BRIEF, { R3: 'harvest' }, { model: 'claude', agentModel: null, attempts: 1 }),
      ].map((task) => (task.id === 'T1' ? { ...task, evidence: { ...task.evidence!, criteria: task.evidence!.criteria.map((each, n) => (n === 0 ? { ...each, recording: 'beds.webm' } : each)) } } : task)),
    }),
  ]
}

/** One app for every other state the page can show. Each is named after it. */
export function everyState(site: string): AppState[] {
  const [building, look, done] = usualApps(site) as [AppState, AppState, AppState]
  const parts = (...changed: AppState['tasks']) => [...HABIT_PARTS.slice(0, 3), ...changed, later('T6', 'Month by month')]
  const quiet = { waiting: null, needsYou: false }
  return [
    app({ id: 'reading', name: 'Reading the idea', doing: 'Reading your idea', costUsd: null }),
    app({ id: 'question', name: 'Asking', running: false, needsYou: true, waiting: { for: 'answer', question: QUESTIONS[0]!, number: 1, atMost: 12 }, conversation: talk(['user', IDEA], ['studio', 'Nice idea. I have what I need on who it’s for and which pages it needs. A few things change the design, so I’ll ask those one at a time.']) }),
    app({ id: 'open-question', name: 'Asking without choices', running: false, needsYou: true, waiting: { for: 'answer', question: { done: false, topic: 'content', question: 'Which habits do you want to start with?', choices: [], suggestion: 'Four common ones, which you can change later' }, number: 7, atMost: 12 } }),
    app({ id: 'paused-early', name: 'Paused at the questions', running: false }),
    app({ id: 'writing-brief', name: 'Writing the brief', step: 'brief', doing: 'Writing the brief' }),
    app({ id: 'brief', name: 'Brief to approve', step: 'brief', running: false, needsYou: true, brief: HABIT_BRIEF, waiting: { for: 'brief' }, conversation: talk(['user', IDEA], ['studio', 'That’s everything. Read the brief and approve it when it’s right. Nothing gets built before that.']) }),
    app({ id: 'making-looks', name: 'Making looks', step: 'look', brief: HABIT_BRIEF, doing: 'Making three looks' }),
    { ...look, ...quiet, id: 'redrawing', name: 'Redrawing a look', running: true, doing: 'Redrawing it with your change', conversation: talk(['user', 'Evening concert: rounder corners']) },
    { ...building, ...quiet, id: 'planning', name: 'Planning', tasks: [], preview: null, doing: 'Planning the parts' },
    { ...building, ...quiet, id: 'first-part', name: 'Building the first part', tasks: [{ ...later('T1', 'Pages and navigation'), status: 'testing', model: 'claude' }, later('T2', 'Add, rename and remove habits')], preview: null },
    { ...building, ...quiet, id: 'rejected', name: 'A try was rejected', tasks: parts({ ...later('T4', 'Week, side by side'), status: 'building', model: 'deepseek', attempt: 2, checks: [...passed(3), { check: 'design', outcome: 'failed', failures: ['src/features/week/Week.module.css:14: The color #d03020 isn’t in your approved look. Use var(--primary).'], ms: 900 }] }) },
    { ...building, ...quiet, id: 'paused', name: 'Paused', running: false },
    { ...building, id: 'stuck', name: 'Stuck', running: false, waiting: { for: 'help', task: 'T4', question: 'Three tries with two models didn’t get the week to fit on a phone. Should it scroll sideways, or show three days at a time?', choices: [], leaveOut: { criteria: textsOf('R3', 'R5'), parts: ['Month by month'] }, worksAlready: [] }, tasks: parts({ ...later('T4', 'Week, side by side'), status: 'stuck', model: 'claude', attempt: 3, checks: [...passed(5), { check: 'acceptance', outcome: 'failed', failures: ['R3.2, 390 px wide: The page is 512 px wide, so it scrolls sideways.', 'R3.1, 390 px wide: Found 5 of the 7 days.'], ms: 9000 }] }) },
    {
      ...building, id: 'works-already', name: 'Maybe it works already', running: false,
      waiting: {
        for: 'help', task: 'T4', choices: ['Try again'], leaveOut: { criteria: textsOf('R3'), parts: [] }, worksAlready: textsOf('R3'),
        question: 'The new tests for “Week, side by side” pass already, although nothing is built for them. Claude (3 times) tried. Either it works already, or the tests look at the wrong thing. How should it go on?',
      },
      tasks: parts({ ...later('T4', 'Week, side by side'), status: 'stuck', model: 'claude' }),
    },
    {
      ...building, id: 'only-part', name: 'Stuck on the only part', running: false, preview: null, brief: { ...HABIT_BRIEF, requirements: HABIT_BRIEF.requirements.slice(0, 1) },
      waiting: { for: 'help', task: 'T1', question: 'Studio can’t finish “Add, rename and remove habits”. Claude (3 times) tried. This stands in the way:\nR1.1: The new habit is gone after reopening the site.\nHow should it go on?', choices: ['Try again', 'Write new tests'], leaveOut: null, worksAlready: [] },
      tasks: [{ ...later('T1', 'Add, rename and remove habits'), status: 'stuck', model: 'claude', attempt: 3 }],
    },
    { ...building, id: 'sign-in', name: 'Signed out', running: false, waiting: { for: 'sign-in', detail: 'ChatGPT isn’t signed in. In another terminal, run: studio signin chatgpt' } },
    { ...building, id: 'limit', name: 'Over the limit', running: false, costUsd: 20.03, waiting: { for: 'limit', detail: 'This app has cost $20.03, and you set $20 as the limit.' } },
    { ...building, id: 'no-cost', name: 'A limit that can’t work', running: false, costUsd: null, waiting: { for: 'no-cost', detail: 'You set a limit of $20.00, but ChatGPT doesn’t say what its work costs, so Studio can’t keep to it. Everything finished is saved. Continue to go on without the limit for this model, or choose another model first.' } },
    { ...building, id: 'problem', name: 'No internet', running: false, waiting: { for: 'problem', detail: 'DeepSeek can’t be reached, and there’s no other model on your list for building.' } },
    { ...look, id: 'long-problem', name: 'A long problem', look: null, waiting: { for: 'problem', detail: `local (3 times) couldn’t write a look that Studio can use.\n${Array.from({ length: 30 }, (_, n) => `Morning ${n + 1}: text-muted (#9a9a92) on background (#fbf9f4) has a contrast of 2.68 to 1 and needs 4.5 to 1.`).join('\n')}\nContinue to try again, or choose another model first.` } },
    { ...building, ...quiet, id: 'local', name: 'Local only', settings: oneModel('local'), sentTo: [], costUsd: null, tasks: building.tasks.map((task) => (task.model ? { ...task, model: 'local' } : task)) },
    { ...done, id: 'part-shown', name: 'Finished, not all shown', tasks: done.tasks.map((task) => (task.id === 'T3' ? { ...task, evidence: { ...task.evidence!, criteria: task.evidence!.criteria.map((each) => ({ ...each, outcome: 'failed' })) } } : task)) },
    {
      ...done, id: 'not-finished', name: 'Stopped before the end',
      // It was changed after its test.
      brief: { ...PLOT_BRIEF, requirements: PLOT_BRIEF.requirements.map((each) => (each.id === 'R2' ? { ...each, criteria: each.criteria.map((one, n) => (n === 0 ? { ...one, text: 'A note keeps its photo after reopening the site' } : one)) } : each)) },
      tasks: [...done.tasks.slice(0, 2), { ...later('T3', 'Harvest'), status: 'stuck', model: 'claude', attempt: 3 }],
      conversation: talk(['user', PLOT_BRIEF.idea], ['studio', 'I couldn’t get the harvest to add up, so I stopped there.']),
    },
    { ...done, id: 'all-proven', name: 'Everything shown', brief: { ...PLOT_BRIEF, requirements: PLOT_BRIEF.requirements.map((each) => ({ ...each, criteria: each.criteria.filter(({ test }) => test === 'browser') })) } },
    {
      ...done, id: 'never-failed', name: 'Finished, never seen failing',
      tasks: done.tasks.map((task) => (task.id === 'T3' ? { ...task, evidence: { ...task.evidence!, neverFailed: ['R3.1'], builtBy: { ...task.evidence!.builtBy, attempts: 0 } } } : task)),
      conversation: talk(['user', PLOT_BRIEF.idea], ['user', 'It works already'], ['studio', 'Studio runs every check on “Harvest” now. The result will say that nobody has seen its tests fail.'], ['studio', '“Harvest” passes every check. You said that some of it works already, so nobody has seen those tests fail.']),
    },
    { ...done, id: 'changed', name: 'Changed afterwards', changed: true },
    app({
      id: 'hostile', name: '<img src=x onerror=alert(1)> \u202Eeman a', step: 'building', needsYou: true, preview: 'javascript:alert(1)', look: { proposal: lookOf(HABIT_LOOKS), changed: [], pages: ['https://example.com/', 'data:text/html,hello', 'nothing'], approved: 0 },
      brief: { ...HABIT_BRIEF, summary: `${'Averylongwordwithoutanyspaces'.repeat(6)} <script>alert(1)</script>` },
      conversation: talk(['studio', '<b>Not bold</b> <a href="https://example.com">not a link</a>\n\u202Eturned around']),
      waiting: { for: 'help', task: 'T1', question: '"><iframe src="https://example.com"></iframe> Which one?', choices: ['<script>alert(2)</script>', 'Unbroken'.repeat(30)], leaveOut: { criteria: ['<b>All of it</b>', 'Unbroken'.repeat(30)], parts: ['<img src=x onerror=alert(4)>'] }, worksAlready: ['<script>alert(5)</script>'] },
      tasks: [{ ...later('T1', '<svg onload=alert(3)>'), status: 'checking', model: '<i>model</i>', checks: [{ check: 'scope', outcome: 'failed', failures: Array.from({ length: 9 }, (_, n) => `src/${'deep/'.repeat(30)}file${n}.ts:1: <u>wrong</u>`), ms: 1 }] }],
    }),
  ]
}
