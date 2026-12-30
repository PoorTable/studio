import { z } from 'zod'

const line = z.string().trim().min(1).max(500)

/** What a brief has to cover. Studio asks only about what the idea leaves open. */
export const TOPICS = ['audience', 'tasks', 'pages', 'content', 'must-haves', 'out-of-scope', 'brand'] as const

/** What the agent writes to `question.yaml`. `done` means that nothing important is open. */
export const Question = z.discriminatedUnion('done', [
  z.strictObject({ done: z.literal(true) }),
  z.strictObject({
    done: z.literal(false),
    topic: z.enum(TOPICS),
    question: line,
    /** Answers to pick from. The user can always write their own. */
    choices: z.array(line).max(4).default([]),
    /** What Studio takes if the user says "You decide". */
    suggestion: line,
  }),
])
export type Question = z.infer<typeof Question>

export const Criterion = z.strictObject({
  id: z.string().regex(/^R\d+\.\d+$/),
  text: line,
  /** `by-hand` ends up under "not tested" in the evidence. */
  test: z.enum(['browser', 'by-hand']),
})
export type Criterion = z.infer<typeof Criterion>

export const Requirement = z.strictObject({
  id: z.string().regex(/^R\d+$/),
  title: line,
  /** In the user's words, as far as they gave any. */
  text: line,
  criteria: z.array(Criterion).min(1),
})
export type Requirement = z.infer<typeof Requirement>

/** `studio/brief.yaml` */
export const Brief = z.strictObject({
  /** Null until the look step suggests one. */
  name: line.nullable(),
  idea: z.string().trim().min(1),
  summary: line,
  audience: line,
  pages: z.array(z.strictObject({ path: z.string().regex(/^\/[a-z0-9/[\]-]*$/), name: line, purpose: line })).min(1),
  data: z.array(z.strictObject({ name: line, fields: z.array(line).min(1) })).default([]),
  requirements: z.array(Requirement).min(1),
  assumptions: z.array(line).default([]),
  outOfScope: z.array(line).default([]),
}).superRefine(({ requirements }, context) => {
  const seen = new Set<string>()
  for (const { id, criteria } of requirements) {
    for (const each of [id, ...criteria.map((criterion) => criterion.id)]) {
      if (seen.has(each)) context.addIssue(`${each} is used twice.`)
      if (each !== id && !each.startsWith(`${id}.`)) context.addIssue(`${each} is listed under ${id}.`)
      seen.add(each)
    }
  }
})
export type Brief = z.infer<typeof Brief>
