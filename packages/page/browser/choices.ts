// Changes to the settings of an app, or of all new ones.
import type { ModelChoice, ModelInfo, Settings, Stage } from './types.ts'
import { STAGES } from './words.ts'

export const STAGE_IDS = Object.keys(STAGES) as Stage[]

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
