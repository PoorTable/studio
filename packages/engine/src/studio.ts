import { ActionError, STAGES, type LessonSwitches, type ModelInfo, type Settings, type Studio } from '@studio/project'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, realpath } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { text, usable } from './actions.ts'
import { lockHome } from './lock.ts'
import type { Options } from './options.ts'
import { JOURNAL, openApp, type RunningApp, type Surroundings } from './running-app.ts'
import { openSites } from './sites.ts'

/** What the engine offers besides `Studio`. */
export interface Engine extends Studio {
  /** For the knowledge store, which asks on every search. */
  switches: LessonSwitches
}

/** Opens every app and goes on where each one stopped. */
export async function openStudio(given: Options): Promise<Engine> {
  await mkdir(given.home, { recursive: true, mode: 0o700 })
  const home = await realpath(given.home)
  const unlock = lockHome(home)
  try {
    // Only now, so that a second Studio leaves nothing behind.
    await mkdir(given.projects, { recursive: true })
    return await open({ ...given, home, projects: await realpath(given.projects) }, unlock)
  } catch (error) {
    unlock()
    throw error
  }
}

async function open(options: Options, unlock: () => void): Promise<Engine> {
  // The list keeps apps whose folder is gone. It's in Studio's own folder, where no project can take it away.
  const [listFile, defaultsFile] = [join(options.home, 'apps.json'), join(options.home, 'defaults.json')]

  const apps = new Map<string, RunningApp>()
  const listeners = new Set<(id: string) => void>()
  let models: ModelInfo[] = []
  let isClosing = false
  let wake = Promise.withResolvers<void>()

  const changed = (id: string) => {
    wake.resolve()
    for (const listener of listeners) {
      try {
        listener(id)
      } catch {
        // Whoever only watches can't stop the work.
      }
    }
  }
  const surroundings: Surroundings = {
    options, changed,
    sites: openSites(options.blueprint, {
      change: changed,
      // Without the looks there is nothing to choose from. Without a preview, the work goes on.
      failed: (id, kind, detail) => { if (kind === 'look') apps.get(id)?.failed(`The looks can't be shown. ${detail}`) },
    }),
    around: () => ({
      isCloud: options.isCloud, now: (options.now?.() ?? new Date()).getTime(),
      companyOf: (model) => models.find(({ id }) => id === model)?.company ?? model,
    }),
  }

  const askModels = async () => { models = await options.models() }
  await askModels().catch(() => {})

  const folders: string[] = readJson(listFile, [])
  for (const folder of folders) {
    if (!existsSync(join(folder, JOURNAL))) continue // Moved or deleted by the user, or on a drive that isn't there.
    const app = openApp(folder, null, surroundings)
    if (apps.has(app.id)) app.close()
    else apps.set(app.id, app)
  }
  await Promise.all([...apps.values()].map((app) => app.clear().then(app.compare)))

  /** One step at a time, for one app at a time. */
  async function work(): Promise<void> {
    const turns = new Map<RunningApp, number>()
    let last: RunningApp | undefined
    for (let turn = 1; !isClosing; turn++) {
      wake = Promise.withResolvers()
      const app = pick([...apps.values()].filter((each) => each.next()), last, turns)
      if (!app) {
        await wake.promise
        continue
      }
      last = app
      turns.set(app, turn)
      await app.run()
    }
  }
  const working = work()

  const existing = (id: string): RunningApp => {
    const app = apps.get(id)
    if (!app || isClosing) throw new ActionError(app ? 'Studio is stopping.' : "This app doesn't exist.")
    return app
  }
  /** Listing the lessons writes the switches of each app into its own. */
  const updateLessons = () => {
    try {
      options.knowledge.list()
    } catch {
      // The store says what is wrong with it where the lessons are shown.
    }
  }
  // The store asks what this function returns, so it gets an answer only after the caller has it.
  setImmediate(() => { if (!isClosing) updateLessons() })

  const defaults = (): Settings => withFirstReady(readJson<Settings>(defaultsFile, UNCHOSEN), models)

  return {
    apps: () => [...apps.values()].map((app) => app.summary()),
    app(id) {
      const app = apps.get(id)
      if (!isClosing) app?.glance()
      return app?.state()
    },
    async models() {
      await askModels()
      return models
    },
    defaults,
    async setDefaults(settings) {
      writeJson(defaultsFile, usable(settings))
    },
    async create(idea, settings) {
      if (isClosing) throw new ActionError('Studio is stopping.')
      const first = { is: 'created' as const, idea: text(idea), settings: usable(settings ?? defaults()) }
      const listed: string[] = readJson(listFile, [])
      const folder = newFolder(options.projects, first.idea, new Set([ALL_APPS, ...listed.map((each) => basename(each)), ...apps.keys()]))
      const id = basename(folder)
      writeJson(listFile, [...listed, folder]) // First, so that the name is taken whatever happens next.
      const app = openApp(folder, { ...first, id }, surroundings)
      apps.set(id, app)
      changed(id)
      return id
    },
    async act(id, action) {
      existing(id).act(action)
      if (action.do === 'settings') updateLessons()
    },
    lessons: () => ({ lessons: options.knowledge.list(), problem: options.knowledge.problem() }),
    editLesson(id, changes) {
      const result = options.knowledge.edit(id, changes)
      if ('refused' in result) throw new ActionError(result.refused)
    },
    removeLesson: (id) => options.knowledge.remove(id),
    switches: (id) => apps.get(id)?.lessonSwitches(),
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async close() {
      if (isClosing) return void await working
      isClosing = true
      for (const app of apps.values()) app.stop()
      wake.resolve()
      await Promise.all([working, surroundings.sites.close()])
      await Promise.all([...apps.values()].map((app) => app.clear()))
      for (const app of apps.values()) app.close()
      unlock()
    },
  }
}

/** Someone who waits for a question goes first. Otherwise Studio stays with one app until that one can't go on. */
function pick(ready: RunningApp[], last: RunningApp | undefined, turns: Map<RunningApp, number>): RunningApp | undefined {
  const longestAgo = (apps: RunningApp[]) => apps.toSorted((a, b) => (turns.get(a) ?? 0) - (turns.get(b) ?? 0))[0]
  // A note takes no time, and it may say that an app has stopped. That can't wait for the job of another one.
  return ready.find((app) => app.next()?.do === 'note') ?? longestAgo(ready.filter((app) => app.isTalking())) ?? ready.find((app) => app === last) ?? longestAgo(ready)
}

const UNCHOSEN: Settings = {
  models: { questions: [], design: [], planning: [], tests: [], building: [] },
  localOnly: false, shareLessons: true, limits: { costUsd: null, minutes: null, attempts: 3 },
}

/** For a step that the user has chosen nothing for: the first model that is ready. Only one, so nothing goes to a second company unasked. */
function withFirstReady(settings: Settings, models: ModelInfo[]): Settings {
  const choicesFor = (stage: (typeof STAGES)[number]) => {
    if (settings.models[stage].length > 0) return settings.models[stage]
    const model = models.find(({ problem, suits, company }) => problem === null && (suits === null || suits.includes(stage)) && !(settings.localOnly && company !== null))
    const variable = model?.suggestedEnv
    return model ? [{ model: model.id, localModel: model.localModel ?? null, passEnv: variable && process.env[variable] ? [variable] : [] }] : []
  }
  return {
    ...settings,
    models: { questions: choicesFor('questions'), design: choicesFor('design'), planning: choicesFor('planning'), tests: choicesFor('tests'), building: choicesFor('building') },
  }
}

/** What a lesson for every app has in place of an app's id. */
const ALL_APPS = 'everyone'

const SMALL_WORDS = new Set(['a', 'an', 'the', 'for', 'of', 'to', 'and', 'or', 'with', 'my', 'our', 'in', 'on', 'that', 'where', 'i', 'we', 'want', 'site', 'website', 'app', 'page'])

/**
 * A new folder with a name that says what it is, such as `habit-tracker-couples`. No name is used twice,
 * also when its folder is gone, because lessons that are private to an app are kept by this name.
 */
function newFolder(projects: string, idea: string, used: Set<string>): string {
  const words = idea.normalize('NFKD').toLowerCase().match(/[a-z0-9]+/g)?.filter((word) => !SMALL_WORDS.has(word)) ?? []
  const name = words.slice(0, 3).join('-').slice(0, 40).replace(/-$/, '') || 'app'
  for (let number = 1; ; number++) {
    const id = number === 1 ? name : `${name}-${number}`
    if (used.has(id)) continue
    try {
      mkdirSync(join(projects, id))
      return join(projects, id)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new ActionError(`Studio can't make a folder in ${projects}: ${(error as Error).message}`)
    }
  }
}

function readJson<T>(file: string, otherwise: T): T {
  if (!existsSync(file)) return otherwise
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} is damaged: ${(error as Error).message}. Repair it, then start Studio again.`)
  }
}

/** In one step, so a stop in the middle leaves the old file. */
function writeJson(file: string, value: unknown): void {
  writeFileSync(`${file}.new`, `${JSON.stringify(value, null, 2)}\n`)
  renameSync(`${file}.new`, file)
}
