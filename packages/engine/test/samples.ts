import { CHECKS, type Architecture, type Brief, type CheckResult, type Direction, type Look, type Plan, type Requirement, type Settings, type Task } from '@studio/project'

export const requirement = (number: number, criteria: Requirement['criteria'] = [{ id: `R${number}.1`, text: `Part ${number} works`, test: 'browser' }]): Requirement =>
  ({ id: `R${number}`, title: `Part ${number}`, text: `I want part ${number}`, criteria })

export const brief = (requirements: Requirement[] = [requirement(1), requirement(2)], changes: Partial<Brief> = {}): Brief => ({
  name: null, idea: 'a habit tracker', summary: 'Track habits.', audience: 'Two people',
  pages: [{ path: '/', name: 'Home', purpose: 'See the week' }], data: [], requirements, assumptions: [], outOfScope: [], ...changes,
})

/** The words of these criteria and their requirements, as `requirement` writes them. */
export const wordsFor = (ids: string[]): Record<string, string> => Object.fromEntries(ids.flatMap((id) => {
  const number = id.slice(1).split('.')[0]
  return [[`R${number}`, `I want part ${number}`], [id, `Part ${number} works`]]
}))

export const screenshots = (id: string) => [390, 1280].map((width) => ({ file: `${id}-${width}.png`, width, label: `${width} px` }))

export const task = (number: number, changes: Partial<Task> = {}): Task => ({
  id: `T${number}`, title: `Build part ${number}`, module: `part-${number}`, criteria: [`R${number}.1`], details: `Make part ${number}.`,
  files: [], names: [], dependsOn: [], packages: [], components: [], ...changes,
})

export const plan = (tasks: Task[] = [task(1), task(2)]): Plan => ({ tasks })

export const architecture = (names: string[] = ['part-1', 'part-2']): Architecture =>
  ({ modules: names.map((name) => ({ name, purpose: `Holds ${name}`, uses: [] })) })

export const direction = (name: string, changes: Partial<Direction> = {}): Direction => ({
  name, idea: `${name} and simple`, productName: 'Twosome', voice: ['warm'],
  colors: {
    background: '#ffffff', surface: '#f8f8f8', text: '#111111', 'text-muted': '#444444', border: '#dddddd', primary: '#0044aa', 'on-primary': '#ffffff',
    accent: '#884400', 'on-accent': '#ffffff', danger: '#aa0000', 'on-danger': '#ffffff', success: '#006622', focus: '#0044aa',
  },
  fonts: { heading: 'Plain', body: 'Plain' }, corners: 'soft', density: 'normal', ...changes,
})

export const look = (...names: string[]): Look => ({
  directions: (names.length > 0 ? names : ['Calm', 'Bright']).map((name) => direction(name)),
  screen: [{ part: 'header', links: ['Home'] }, { part: 'footer', text: 'Made at home' }],
})

export const passed = (names: readonly CheckResult['check'][] = CHECKS): CheckResult[] =>
  names.map((check) => ({ check, outcome: 'passed', failures: [], ms: 1 }))

export const settings = (changes: Partial<Settings> = {}): Settings => {
  const models = [{ model: 'red', localModel: null, passEnv: [] }]
  return {
    models: { questions: models, design: models, planning: models, tests: models, building: models },
    localOnly: false, shareLessons: true, limits: { costUsd: null, minutes: null, attempts: 3 }, ...changes,
  }
}
