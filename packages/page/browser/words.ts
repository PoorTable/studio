// The names and phrases the page uses, in one place.
import { brightness } from './colors.ts'
import type { Card, CheckName, ColorChange, Direction, ModelInfo, Settings, Stage, TaskState } from './types.ts'

export const STAGES: Record<Stage, string> = {
  questions: 'Questions', design: 'Brief and look', planning: 'Planning', tests: 'Writing tests', building: 'Building',
}

export const CHECKS: Record<CheckName, string> = {
  scope: 'Right files only', code: 'Clean code', modules: 'Kept modular', design: 'Matches the look',
  unit: 'Small tests', acceptance: 'Does what you asked', accessibility: 'Accessible', appearance: 'Nothing else moved',
}

export const TOPICS = {
  'audience': 'who it\'s for', 'tasks': 'what people do there', 'pages': 'its pages', 'content': 'what it shows and saves',
  'must-haves': 'what it can\'t do without', 'out-of-scope': 'what to leave out', 'brand': 'its name and looks',
}

export const CORNERS: Record<Direction['corners'], { small: string; large: string }> = {
  sharp: { small: '0px', large: '0px' }, soft: { small: '6px', large: '7px' }, round: { small: '9px', large: '12px' },
}

const TEXTS: Partial<Record<ColorChange['color'], string>> = {
  'text': 'the text', 'text-muted': 'the quieter text', 'on-primary': 'the text on the main color', 'on-accent': 'the text on the accent color', 'on-danger': 'the text on warnings',
}

/** What Studio did to colors that were too close to what's behind them. */
export function changedColors(changes: ColorChange[]): string {
  const moved = (how: 'darker' | 'lighter') => {
    const colors = changes.filter(({ from, to }) => (brightness(to) < brightness(from)) === (how === 'darker'))
    return colors.length > 0 ? [`${list(colors.map(({ color }) => TEXTS[color] ?? color))} ${how}`] : []
  }
  return `Studio made ${list([...moved('darker'), ...moved('lighter')])}, so that it's easy to read.`
}

/** "a", "a and b", "a, b and c" */
export function list(words: string[]): string {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

export function count(number: number, one: string, many = `${one}s`): string {
  return `${number} ${number === 1 ? one : many}`
}

export function dollars(amount: number): string {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
}

export function duration(minutes: number): string {
  const all = Math.round(minutes)
  const hours = Math.floor(all / 60)
  return hours === 0 ? count(all, 'minute') : [count(hours, 'hour'), all % 60 > 0 && count(all % 60, 'minute')].filter(Boolean).join(' ')
}

export function modelName(id: string | null, models: ModelInfo[] | null): string {
  return models?.find((model) => model.id === id)?.label ?? id ?? 'an unknown model'
}

/** The companies that these settings let Studio send an app to. */
export function companies(settings: Settings, models: ModelInfo[] | null): string[] {
  if (settings.localOnly) return []
  const used = new Set(Object.values(settings.models).flat().map(({ model }) => model))
  return [...new Set((models ?? []).filter(({ id }) => used.has(id)).flatMap(({ company }) => company ?? []))]
}

type Parts = { done: number; all: number; stuck: number }

export function partsOf(tasks: TaskState[]): Parts {
  const having = (wanted: TaskState['status']) => tasks.filter(({ status }) => status === wanted).length
  return { done: having('done'), all: tasks.length, stuck: having('stuck') }
}

/** What to call an app that Studio has stopped working on. */
export function ended({ done, all, stuck }: Parts): string {
  if (done === all) return 'Finished'
  return `Not finished, ${stuck > 0 ? `${count(stuck, 'part')} ${stuck === 1 ? 'is' : 'are'} stuck` : `${done} of ${all} parts done`}`
}

/** What stands in place of any result while the project isn't what was checked. */
export const CHANGED = 'Changed since it was checked'

/** Where an app stands, for Home. */
export function standing({ step, running, changed, waitingFor, parts, proven }: Card): string {
  const progress = parts ? `, ${parts.done} of ${parts.all} parts done` : ''
  const paused = !running && waitingFor === null
  switch (step) {
    case 'questions': return paused ? 'Paused at the questions' : 'Getting to know your idea'
    case 'brief': return waitingFor === 'brief' ? 'Brief ready to approve' : 'Writing the brief'
    case 'look': return waitingFor === 'look' ? 'Look ready to approve' : 'Making the looks'
    case 'building': return paused ? `Paused${progress}` : parts ? `Building${progress}` : 'Planning the parts'
    case 'done': {
      if (changed) return CHANGED
      if (parts && parts.done < parts.all) return ended(parts)
      if (!proven) return 'Finished'
      if (proven.passed === proven.all) return 'Finished, every test passed'
      if (proven.open > 0) return `Finished, ${proven.passed} of ${proven.all} requirements shown to work`
      if (proven.neverFailed.length > 0) return `Finished, ${count(proven.neverFailed.length, 'test')} never seen failing`
      return 'Finished, tested as far as possible'
    }
  }
}

/** What only the user can judge in a finished app. */
export function toCheck({ step, changed, proven }: Pick<Card, 'step' | 'changed' | 'proven'>): string | null {
  if (step !== 'done' || changed || !proven || proven.check.length === 0) return null
  const { check } = proven
  return `Check by hand: ${check.length < 3 ? check.join('; ') : `${check[0]}; ${check[1]}; and ${check.length - 2} more`}`
}

/** What an app needs from the user, if it's more than an approval that `standing` names already. */
export function need({ waitingFor }: Card): string | null {
  switch (waitingFor) {
    case 'answer': case 'help': return '1 question for you'
    case 'sign-in': return 'Needs you to sign in'
    case 'limit': return 'Reached a limit you set'
    case 'no-cost': return 'Your cost limit can\'t work'
    case 'problem': return 'Stopped, needs you'
    default: return null
  }
}
