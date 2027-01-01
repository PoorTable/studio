// The form of everything the page may send. What doesn't fit never reaches Studio.
import { Brief, MOST_TRIES, STAGES, type Action, type Settings, type SetupAction } from '@studio/project'
import { z } from 'zod'

const text = z.string().trim().min(1).max(20_000)

const task = z.string().regex(/^T\d{1,6}$/)

const ModelChoice = z.strictObject({
  model: z.string().regex(/^[a-z][a-z0-9-]{0,49}$/),
  localModel: z.string().trim().min(1).max(200).nullable(),
  // Someone may paste the key itself, so the message doesn't repeat what was sent.
  passEnv: z.array(z.string().max(100).regex(/^[A-Z][A-Z0-9_]*$/, 'Give the name of a variable, such as DEEPSEEK_API_KEY, not the key itself.')).max(10),
})

const settingsWith = (fewest: number) => z.strictObject({
  models: z.record(z.enum(STAGES), z.array(ModelChoice).min(fewest, 'Choose a model for every step.').max(10)),
  localOnly: z.boolean(),
  shareLessons: z.boolean(),
  limits: z.strictObject({
    costUsd: z.number().positive().nullable(),
    minutes: z.number().positive().nullable(),
    attempts: z.number().int().min(1).max(MOST_TRIES),
  }),
}) satisfies z.ZodType<Settings>

export const SettingsBody = settingsWith(1)
/** Before the first choice no step has a model, and the user may still change everything else. */
export const DefaultsBody = settingsWith(0)

export const NewAppBody = z.strictObject({ idea: text, settings: SettingsBody.optional() })

export const LessonBody = z.strictObject({ title: z.string().trim().min(1).max(200), text })

const id = z.string().regex(/^[a-z][a-z0-9-]{0,49}$/)

/** No key has a place here. In the app, a key goes from the window to the app and never through this address. */
export const SetupBody = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('install'), need: id }),
  z.strictObject({ do: z.literal('sign-in'), model: id }),
  z.strictObject({ do: z.literal('test'), model: id, test: z.enum(['fit', 'escape']), localModel: z.string().trim().min(1).max(200).nullable() }),
  z.strictObject({ do: z.literal('stop'), what: z.enum(['install', 'sign-in', 'test']), of: id }),
]) satisfies z.ZodType<SetupAction>

export const ActionBody = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('answer'), answer: text.nullable() }),
  z.strictObject({ do: z.literal('approve-brief'), brief: Brief }),
  z.strictObject({ do: z.literal('comment-look'), text }),
  z.strictObject({ do: z.literal('approve-look'), direction: z.number().int().min(0).max(2) }),
  z.strictObject({ do: z.literal('help'), answer: text }),
  z.strictObject({ do: z.literal('leave-out'), task }),
  z.strictObject({ do: z.literal('works-already'), task }),
  z.strictObject({ do: z.literal('change'), text }),
  z.strictObject({ do: z.literal('check') }),
  z.strictObject({ do: z.literal('pause') }),
  z.strictObject({ do: z.literal('continue') }),
  z.strictObject({ do: z.literal('settings'), settings: SettingsBody }),
]) satisfies z.ZodType<Action>
