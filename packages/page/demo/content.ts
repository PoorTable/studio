// What the made-up apps are about.
import type { Brief, CheckResult, CriterionResult, Lesson, ModelInfo, Question, Settings, TaskEvidence, TaskState } from '@studio/project'
import { CHECKS } from '@studio/project'

const choice = (model: string) => ({ model, localModel: model === 'local' ? 'qwen3:8b' : null, passEnv: model === 'claude' ? ['ANTHROPIC_API_KEY'] : model === 'deepseek' ? ['DEEPSEEK_API_KEY'] : [] })

export const SETTINGS: Settings = {
  models: {
    questions: [choice('deepseek'), choice('claude')], design: [choice('claude')], planning: [choice('claude')],
    tests: [choice('claude')], building: [choice('deepseek'), choice('claude')],
  },
  localOnly: false,
  shareLessons: true,
  limits: { costUsd: 20, minutes: 360, attempts: 3 },
}

/** A new Studio, where nobody has chosen a model. */
export const UNCHOSEN: Settings = { ...SETTINGS, models: { questions: [], design: [], planning: [], tests: [], building: [] } }

export const oneModel = (model: string): Settings => ({
  ...SETTINGS,
  localOnly: model === 'local',
  models: { questions: [choice(model)], design: [choice(model)], planning: [choice(model)], tests: [choice(model)], building: [choice(model)] },
})

const every = ['questions', 'design', 'planning', 'tests', 'building'] as const
export const MODELS: ModelInfo[] = [
  { id: 'claude', label: 'Claude', company: 'Anthropic', problem: null, suggestedEnv: 'ANTHROPIC_API_KEY', suits: [...every] },
  { id: 'chatgpt', label: 'ChatGPT', company: 'OpenAI', problem: 'ChatGPT needs Codex, which isn\'t installed yet.', suggestedEnv: 'OPENAI_API_KEY', suits: null },
  { id: 'deepseek', label: 'DeepSeek', company: 'DeepSeek', problem: null, suggestedEnv: 'DEEPSEEK_API_KEY', suits: [...every] },
  { id: 'local', label: 'Local model', company: null, problem: null, suggestedEnv: null, suits: ['questions', 'design'], notes: ['Context is 8,192 tokens. Building needs at least 64,000. Raise the context length in Ollama\'s settings, or restart it with: OLLAMA_CONTEXT_LENGTH=64000 ollama serve'] },
]

export const IDEA = 'A habit tracker for couples, so we can see each other’s week at a glance'

type Open = Extract<Question, { done: false }>
export const QUESTIONS: Open[] = [
  { done: false, topic: 'tasks', question: 'How should the site know who is ticking?', choices: ['Two buttons, one each', 'Switch person at the top'], suggestion: 'Two buttons, one each' },
  { done: false, topic: 'content', question: 'If one of you misses a day, what should the other see?', choices: ['Just an empty square', 'A gentle note'], suggestion: 'Just an empty square' },
  { done: false, topic: 'brand', question: 'Do you have a name, logo or colors already?', choices: ['No, make them for me', 'Only a name'], suggestion: 'No, make them for me' },
]

const requirement = (id: string, title: string, text: string, ...criteria: (string | { byHand: string })[]) => ({
  id, title, text,
  criteria: criteria.map((each, n) => ({ id: `${id}.${n + 1}`, text: typeof each === 'string' ? each : each.byHand, test: typeof each === 'string' ? 'browser' as const : 'by-hand' as const })),
})

export const HABIT_BRIEF: Brief = {
  name: null, idea: IDEA,
  summary: 'A shared habit tracker for two people at home. One website you both open. Each of you ticks your own habits, and the week shows you side by side.',
  audience: 'two people who live together',
  pages: [{ path: '/', name: 'This week', purpose: 'both weeks on one screen' }, { path: '/habits', name: 'Habits', purpose: 'add, rename and remove' }, { path: '/history', name: 'History', purpose: 'earlier months' }],
  data: [{ name: 'Habit', fields: ['name', 'start date'] }, { name: 'Tick', fields: ['habit', 'person', 'day'] }],
  requirements: [
    requirement('R1', 'Add, rename and remove habits', 'We both add our own things to the list.', 'A new habit is still there after reopening the site', 'Removing a habit asks first'),
    requirement('R2', 'Each person ticks their own', 'Two buttons, one each.', 'Ticking for Ana leaves Ben’s side empty'),
    requirement('R3', 'See both weeks on one screen', 'So we can see each other’s week at a glance.', 'Seven days and both people show at phone width', 'Nothing scrolls sideways on a phone'),
    requirement('R4', 'Show a missed day as an empty square', 'Nothing that nags.', 'A missed day shows no message, color or count', { byHand: 'The tone feels right to both of you' }),
    requirement('R5', 'Look back month by month', 'See how last month went.', 'Last month shows exactly the ticks that were entered'),
  ],
  assumptions: ['The week starts on Monday', 'Both of you use the same website, without signing in'],
  outOfScope: ['Sign-in', 'Email reminders', 'Putting it online'],
}

export const PLOT_BRIEF: Brief = {
  name: 'Plot diary', idea: 'A diary for my allotment, so I remember what grew where',
  summary: 'A diary for one allotment. Every bed has its own page with what grew there, what happened and what came out.',
  audience: 'one gardener, on a phone with muddy hands',
  pages: [{ path: '/', name: 'Beds', purpose: 'every bed at a glance' }, { path: '/diary', name: 'Diary', purpose: 'notes by day' }, { path: '/harvest', name: 'Harvest', purpose: 'kilos by crop' }],
  data: [{ name: 'Bed', fields: ['name', 'crop', 'planted'] }, { name: 'Note', fields: ['bed', 'day', 'text'] }],
  requirements: [
    requirement('R1', 'See every bed at a glance', 'What is growing where, right now.', 'Each bed shows its crop and the day it was planted', 'All beds fit without scrolling sideways on a phone'),
    requirement('R2', 'Write a note for a bed', 'Frost, slugs, whatever happened.', 'A note is still there after reopening the site', 'Newest notes come first'),
    requirement('R3', 'Add up the harvest', 'So I know what was worth it.', 'Two entries for leeks add up to one total'),
    requirement('R4', 'Big enough for muddy hands', 'I use it outside.', 'Every button is at least 44 pixels high', { byHand: 'It works on your own phone, outside in the sun' }),
  ],
  assumptions: ['Weights are in kilos'], outOfScope: ['Photos', 'Weather'],
}

export const passed = (until: number = CHECKS.length): CheckResult[] => CHECKS.slice(0, until).map((check, n) => ({ check, outcome: 'passed', failures: [], ms: 800 * (n + 1) }))

/** A finished part, with proof for each requirement it covers. The pictures are in `demo/<folder>`. */
export function finished(id: string, title: string, brief: Brief, covers: Record<string, string>, by: TaskEvidence['builtBy'] = { model: 'deepseek', agentModel: 'deepseek-v4-pro', attempts: 1 }): TaskState {
  const criteria = Object.entries(covers).flatMap(([covered, picture]) => {
    const { criteria } = brief.requirements.find((each) => each.id === covered)!
    return criteria.map((each, n): CriterionResult => ({
      id: each.id,
      outcome: each.test === 'by-hand' ? 'not-tested' : 'passed',
      tests: each.test === 'by-hand' ? [] : ['on a phone', 'on a desktop'].map((size) => `${each.text}, ${size}`),
      screenshots: n > 0 ? [] : [{ file: `${picture}-desktop.png`, width: 1280, label: covered }, { file: `${picture}-phone.png`, width: 390, label: covered }],
      recording: null,
    }))
  })
  const evidence: TaskEvidence = {
    task: id, title, module: 'main', criteria, words: Object.fromEntries(brief.requirements.filter(({ id }) => id in covers).flatMap((each) => [each, ...each.criteria]).map(({ id, text }) => [id, text])), checks: passed(), builtBy: by, costUsd: 0.31, hints: by.attempts > 1 ? ['Name colors, never write them'] : [], finishedAt: `2026-12-29T1${id.slice(1)}:00:00Z`,
  }
  return { id, title, status: 'done', attempt: by.attempts, model: by.model, checks: passed(), evidence }
}

export const later = (id: string, title: string): TaskState => ({ id, title, status: 'waiting', attempt: 1, model: null, checks: [], evidence: null })

/** The parts of the habit tracker, all finished. */
export const HABIT_PARTS: TaskState[] = [
  { ...finished('T1', 'Pages and navigation', HABIT_BRIEF, {}), evidence: null },
  finished('T2', 'Add, rename and remove habits', HABIT_BRIEF, { R1: 'habits' }, { model: 'deepseek', agentModel: 'deepseek-v4-pro', attempts: 2 }),
  finished('T3', 'Each person ticks their own', HABIT_BRIEF, { R2: 'week' }),
  finished('T4', 'Week, side by side', HABIT_BRIEF, { R3: 'week' }, { model: 'deepseek', agentModel: 'deepseek-v4-pro', attempts: 2 }),
  finished('T5', 'Missed days', HABIT_BRIEF, { R4: 'week' }, { model: 'claude', agentModel: null, attempts: 1 }),
  finished('T6', 'Month by month', HABIT_BRIEF, { R5: 'history' }),
]

/** Every criterion of these requirements of the habit tracker, in its own words. */
export function textsOf(...ids: string[]): string[] {
  return HABIT_BRIEF.requirements.filter(({ id }) => ids.includes(id)).flatMap(({ criteria }) => criteria.map(({ text }) => text))
}

export const HELP = { question: 'If you add a habit on Wednesday, how should Monday and Tuesday look?', choices: ['Leave them blank', 'Count as missed'], leaveOut: { criteria: textsOf('R4'), parts: [] }, worksAlready: [] }

export const LESSONS: Lesson[] = [
  { id: 'name-colors', title: 'Name colors, never write them', text: 'When a component needs a color that seems to be missing, look through the names in tokens.css first. A literal color, even one that looks right, fails the design check. For a lighter shade, use the surface color.', app: 'twosome', job: 'build', check: 'design', model: 'deepseek', libraries: {}, at: '2026-12-28T16:20:00Z', given: 6, passed: 5 },
  { id: 'reload-list', title: 'Refresh the list after saving', text: 'After a Server Action writes to the database, call revalidatePath for the page that shows the list. Without it, the acceptance test still sees the old list and fails, although the row is saved.', app: 'plot-diary', job: 'build', check: 'acceptance', model: 'claude', libraries: { next: 16 }, at: '2026-12-27T10:05:00Z', given: 3, passed: 3 },
  { id: 'phone-grid', title: 'Seven columns on a phone', text: 'A row label next to seven columns doesn’t fit in 390 pixels. Put the label above its row on narrow screens.', app: null, job: 'plan', check: null, model: null, libraries: {}, at: '2026-12-26T09:00:00Z', given: 0, passed: 0 },
]
