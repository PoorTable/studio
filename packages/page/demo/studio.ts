// A made-up Studio. It keeps everything in memory, starts no agent and sends nothing anywhere.
import { ActionError, CHECKS, type Action, type AppState, type Settings, type Studio, type TaskState } from '@studio/project'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { HABIT_BRIEF, HABIT_PARTS, HELP, later, LESSONS, MODELS, QUESTIONS, SETTINGS } from './content.ts'
import { HABIT_LOOKS, lookOf } from './looks.ts'

/** What an action answers. */
type Given = Action | null

export interface DemoOptions {
  apps: AppState[]
  /** Where the made-up websites run. */
  site: string
  /** How long one small step of the pretended work takes. */
  paceMs?: number
  /** From the made-up setup, so that both say the same. */
  models?: Studio['models']
  defaults?: Settings
}

export const projectFolder = (name: string) => fileURLToPath(new URL(name, import.meta.url))

export function companiesOf(settings: Settings): string[] {
  const used = Object.values(settings.models).flat().map(({ model }) => model)
  return settings.localOnly ? [] : MODELS.filter(({ id, company }) => company && used.includes(id)).map(({ company }) => company!)
}

export function demoStudio({ apps, site, paceMs = 900, models = async () => MODELS, defaults = SETTINGS }: DemoOptions): Studio {
  const all = new Map(apps.map((app) => [app.id, app]))
  const listeners = new Set<(id: string) => void>()
  const waits = new Map<string, (given: Given) => void>()
  const ending = new AbortController()
  let lessons = LESSONS

  const app = (id: string) => all.get(id)!
  const change = (id: string, changes: Partial<AppState>) => {
    all.set(id, { ...app(id), ...changes })
    for (const listener of listeners) listener(id)
  }
  const say = (id: string, from: 'studio' | 'user', text: string) => change(id, { conversation: [...app(id).conversation, { from, text, at: new Date().toISOString() }] })
  /** Pretends to work, for as long as the app isn't paused. */
  const work = async (id: string, steps: number, doing?: string) => {
    if (doing) change(id, { doing })
    await wait(paceMs * steps, null, { signal: ending.signal })
    while (!app(id).running && app(id).waiting === null) await wait(Math.min(paceMs, 50), null, { signal: ending.signal })
  }
  const ask = async (id: string, waiting: NonNullable<AppState['waiting']>, running = false): Promise<Given> => {
    change(id, { waiting, running, needsYou: true, doing: null })
    const given = await new Promise<Given>((resolve) => waits.set(id, resolve))
    change(id, { waiting: null, running: true, needsYou: false })
    return given
  }

  /** The whole way from an idea to a finished website. */
  async function run(id: string): Promise<void> {
    await work(id, 1, 'Reading your idea')
    say(id, 'studio', 'Nice idea. I have what I need on who it’s for and which pages it needs. A few things change the design, so I’ll ask those one at a time.')
    for (const [n, question] of QUESTIONS.entries()) {
      const given = await ask(id, { for: 'answer', question, number: n + 1, atMost: 12 })
      say(id, 'studio', question.question)
      say(id, 'user', given?.do === 'answer' && given.answer !== null ? given.answer : 'You decide')
      await work(id, 0.6, 'Thinking about your answer')
    }
    change(id, { step: 'brief' })
    await work(id, 1.5, 'Writing the brief')
    say(id, 'studio', 'That’s everything. Read the brief and approve it when it’s right. Nothing gets built before that.')
    change(id, { brief: { ...HABIT_BRIEF, idea: app(id).idea }, costUsd: 0.06 })
    const approved = await ask(id, { for: 'brief' })
    if (approved?.do === 'approve-brief') change(id, { brief: approved.brief })

    change(id, { step: 'look' })
    await work(id, 2, 'Making three looks')
    say(id, 'studio', 'The brief is approved. Here are three looks on a real page of your app, so what you pick is what gets built.')
    change(id, { look: { proposal: lookOf(HABIT_LOOKS), changed: [], pages: HABIT_LOOKS.map((_, n) => `${site}/look/twosome/${n}`), approved: null }, costUsd: 0.19 })
    for (;;) {
      const given = await ask(id, { for: 'look' })
      if (given?.do === 'approve-look') {
        change(id, { name: 'Twosome', step: 'building', look: { ...app(id).look!, approved: given.direction } })
        say(id, 'studio', 'I’m building it part by part now. In this demo, the website always has the first look.')
        break
      }
      if (given?.do === 'comment-look') say(id, 'user', given.text)
      await work(id, 2, 'Redrawing it with your change')
      say(id, 'studio', 'I’ve changed it. In this demo, the pages stay as they were.')
    }
    await work(id, 1.5, 'Planning the parts')
    await build(id, HABIT_PARTS.map(({ id: part, title }) => later(part, title)))
  }

  async function build(id: string, tasks: TaskState[]): Promise<void> {
    change(id, { tasks, doing: null })
    const set = (part: string, changes: Partial<TaskState>) => change(id, { tasks: app(id).tasks.map((task) => (task.id === part ? { ...task, ...changes } : task)) })
    for (const { id: part, status } of tasks) {
      if (status === 'done') continue
      const result = HABIT_PARTS.find((each) => each.id === part)!
      if (part === 'T5' && app(id).waiting === null) {
        set(part, { status: 'stuck' })
        await answered(id, part)
        if (!app(id).tasks.some((task) => task.id === part)) continue
      }
      set(part, { status: 'testing', model: result.model })
      await work(id, 1)
      set(part, { status: 'building' })
      await work(id, 1.5)
      for (let n = 0; n <= CHECKS.length; n++) {
        set(part, { status: 'checking', checks: result.checks.slice(0, n) })
        await work(id, 0.35)
      }
      set(part, result)
      change(id, { preview: `${site}/twosome`, costUsd: (app(id).costUsd ?? 0) + 0.31, minutes: app(id).minutes + 7 })
    }
    change(id, { step: 'done', running: false })
    say(id, 'studio', 'Everything in your brief is built.')
  }

  async function answered(id: string, part: string): Promise<void> {
    const given = await ask(id, { for: 'help', task: part, ...HELP }, true)
    if (given?.do === 'help') say(id, 'studio', `Got it: ${given.answer}. I added that to the brief and its test.`)
    if (given?.do === 'leave-out') leaveOut(id, part, HELP.leaveOut)
  }

  function leaveOut(id: string, part: string, { criteria, parts }: { criteria: string[]; parts: string[] }): void {
    const brief = app(id).brief!
    const requirements = brief.requirements.map((each) => ({ ...each, criteria: each.criteria.filter(({ text }) => !criteria.includes(text)) })).filter((each) => each.criteria.length > 0)
    change(id, {
      brief: { ...brief, requirements, outOfScope: [...brief.outOfScope, ...criteria] },
      tasks: app(id).tasks.filter((task) => task.id !== part && !parts.includes(task.title)),
    })
    say(id, 'user', 'Leave this out')
    say(id, 'studio', 'It’s out of the brief. Studio goes on with the rest.')
  }

  async function checkAgain(id: string): Promise<void> {
    say(id, 'user', 'Check it again')
    change(id, { step: 'building', running: true, changed: false })
    await work(id, 2, 'Checking your changes')
    change(id, { step: 'done', running: false, doing: null })
    say(id, 'studio', 'Everything in your brief is built.')
  }

  /** What the app's state expects of each action, so that the page gets to show a refusal too. */
  function act(id: string, action: Action): void {
    const { waiting, running, step } = app(id)
    const expected: Partial<Record<Action['do'], boolean>> = {
      'answer': waiting?.for === 'answer', 'approve-brief': waiting?.for === 'brief', 'comment-look': waiting?.for === 'look', 'approve-look': waiting?.for === 'look',
      'help': waiting?.for === 'help', 'pause': running, 'continue': !running && step !== 'done', 'change': waiting?.for === 'help' || step === 'done',
      'leave-out': waiting?.for === 'help' && waiting.leaveOut !== null, 'works-already': waiting?.for === 'help' && waiting.worksAlready.length > 0, 'check': step === 'done',
    }
    if (expected[action.do] === false) throw new ActionError('That doesn’t fit what this app is doing right now.')
    if (action.do === 'pause') return change(id, { running: false, doing: null })
    if (action.do === 'settings') return change(id, { settings: action.settings, sentTo: [...new Set([...app(id).sentTo, ...companiesOf(action.settings)])] })
    if (action.do === 'change') {
      say(id, 'user', action.text)
      return say(id, 'studio', 'On it. I’ll ask a couple of questions, then update the brief for you to approve. In this demo, it ends here.')
    }
    if (action.do === 'check') return start(checkAgain(id))
    const next = waits.get(id)
    if (action.do === 'continue' && !next) return change(id, { running: true, waiting: null, needsYou: false, doing: step === 'building' ? null : 'Going on' })
    waits.delete(id)
    if (next) return next(action)
    // An app that was made in this state from the start.
    change(id, { waiting: null, running: true, needsYou: false, doing: 'Going on with your answer' })
    if (action.do === 'approve-look') change(id, { look: { ...app(id).look!, approved: action.direction }, step: 'building', doing: 'Planning the parts' })
    if (action.do === 'approve-brief') change(id, { brief: action.brief, step: 'look', doing: 'Making three looks' })
    if (action.do === 'comment-look') say(id, 'user', action.text)
    if (action.do === 'leave-out' && waiting?.for === 'help') leaveOut(id, action.task, waiting.leaveOut!)
    if (action.do === 'works-already') {
      say(id, 'user', 'It works already')
      say(id, 'studio', 'Studio runs every check on it now. The result will say that nobody has seen its tests fail.')
      change(id, { doing: null, tasks: app(id).tasks.map((task) => (task.status === 'stuck' ? { ...task, status: 'checking' } : task)) })
    }
    if (action.do === 'help') {
      say(id, 'studio', `Got it: ${action.answer}. I added that to the brief and its test.`)
      change(id, { doing: null, tasks: app(id).tasks.map((task) => (task.status === 'stuck' ? { ...task, status: 'waiting' } : task)) })
    }
  }

  const start = (work: Promise<void>) => void work.catch((error) => {
    if (!ending.signal.aborted) throw error
  })

  return {
    apps: () => [...all.values()].map(({ id, name, step, running, needsYou, changed }) => ({ id, name, step, running, needsYou, changed })),
    app: (id) => all.get(id),
    models,
    defaults: () => defaults,
    setDefaults: async (settings) => { defaults = settings },
    create: async (idea, settings = defaults) => {
      const id = `app-${all.size + 1}`
      const now = new Date().toISOString()
      all.set(id, {
        id, name: 'New app', step: 'questions', running: true, needsYou: false, changed: false, idea, folder: projectFolder('twosome'), settings, sentTo: companiesOf(settings),
        waiting: null, doing: null, conversation: [{ from: 'user', text: idea, at: now }], brief: null, look: null, tasks: [], preview: null, costUsd: null, minutes: 0,
      })
      start(run(id))
      return id
    },
    act: async (id, action) => act(id, action),
    lessons: () => ({ lessons, problem: null }),
    editLesson: (id, changes) => {
      if (changes.text.split(/\s+/).length > 200) throw new ActionError('A lesson can have at most 200 words.')
      lessons = lessons.map((lesson) => (lesson.id === id ? { ...lesson, ...changes } : lesson))
    },
    removeLesson: (id) => { lessons = lessons.filter((lesson) => lesson.id !== id) },
    onChange: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close: async () => ending.abort(),
  }
}
