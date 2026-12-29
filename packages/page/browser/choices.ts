// Changes to the settings of an app, or of all new ones.
import type { ModelChoice, ModelInfo, Settings, Stage } from './types.ts'
import { companies, list, STAGES } from './words.ts'

export const STAGE_IDS = Object.keys(STAGES) as Stage[]

/** As many as Studio itself allows. A test compares them, because that file can't be loaded here. */
export const TRIES = 10

/** A model as it's set up elsewhere in these settings, or as it's usually set up. */
export function choiceOf(id: string, settings: Settings, models: ModelInfo[]): ModelChoice {
  const same = Object.values(settings.models).flat().find(({ model }) => model === id)
  const { suggestedEnv, localModel } = models.find((model) => model.id === id) ?? {}
  return same ?? { model: id, localModel: localModel ?? null, passEnv: suggestedEnv ? [suggestedEnv] : [] }
}

/** One model for every step. */
export function onlyModel(settings: Settings, choice: ModelChoice): Settings {
  return { ...settings, models: Object.fromEntries(STAGE_IDS.map((stage) => [stage, [choice]])) as Settings['models'] }
}

/** The model that does everything, or null when several share the work. */
export function theModel(settings: Settings): string | null {
  const used = new Set(Object.values(settings.models).flat().map(({ model }) => model))
  return used.size === 1 ? [...used][0]! : null
}

/** Whether every step has a model. On a new Studio none has. */
export function isChosen(settings: Settings): boolean {
  return Object.values(settings.models).every((choices) => choices.length > 0)
}

export function changeChoices(settings: Settings, change: (choice: ModelChoice) => ModelChoice): Settings {
  return { ...settings, models: Object.fromEntries(STAGE_IDS.map((stage) => [stage, settings.models[stage].map(change)])) as Settings['models'] }
}

/** The model on this computer, by the fact that no company receives anything. */
export function localId(models: ModelInfo[]): string | null {
  return models.find(({ company }) => company === null)?.id ?? null
}

/** The names of the local models in use. */
export function localNames(settings: Settings, local: string | null): (string | null)[] {
  return [...new Set(Object.values(settings.models).flat().filter(({ model }) => model === local).map(({ localModel }) => localModel))]
}

/** What the start page says about where the work goes. */
export function whereItGoes(settings: Settings, models: ModelInfo[]): string {
  if (!isChosen(settings)) return 'Choose a model first. Before that, nothing starts.'
  const sentTo = companies(settings, models)
  return sentTo.length > 0 ? `Your idea and code will go to ${list(sentTo)}.` : 'Your idea and code stay on this computer. Only building gets packages from npm.'
}
