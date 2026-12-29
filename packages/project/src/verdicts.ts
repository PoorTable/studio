import { z } from 'zod'

/** What the agent writes to `verdict.yaml` after comparing a test with the brief. */
export const Verdict = z.strictObject({
  verdict: z.enum(['test-is-right', 'test-is-wrong', 'unclear']),
  /** One or two sentences, for whoever works on it next. */
  reason: z.string().trim().min(1).max(1000),
})
export type Verdict = z.infer<typeof Verdict>

/** What the agent writes to `lesson.yaml`: a new lesson, or the saved one that already says it. */
export const LessonDraft = z.union([
  z.strictObject({ coveredBy: z.string().trim().min(1).max(200) }),
  z.strictObject({ title: z.string().trim().min(1).max(200), text: z.string().trim().min(1).max(4000) }),
])
export type LessonDraft = z.infer<typeof LessonDraft>
