import { z } from 'zod'

export const CHECKS = ['scope', 'code', 'modules', 'design', 'unit', 'acceptance', 'accessibility', 'appearance'] as const
export type CheckName = (typeof CHECKS)[number]

/** What one check found. `failures` go to the agent word for word, so each one says what is wrong and where. */
export const CheckResult = z.strictObject({
  check: z.enum(CHECKS),
  outcome: z.enum(['passed', 'failed', 'not-run']),
  failures: z.array(z.string()).default([]),
  ms: z.number().nonnegative(),
})
export type CheckResult = z.infer<typeof CheckResult>

/** What the acceptance tests showed about one criterion. */
export const CriterionResult = z.strictObject({
  id: z.string(),
  outcome: z.enum(['passed', 'failed', 'not-tested']),
  /** Names of the tests that cover it. */
  tests: z.array(z.string()),
  /** Paths below the feature's evidence folder. */
  screenshots: z.array(z.strictObject({ file: z.string(), width: z.number().int(), label: z.string() })).default([]),
  recording: z.string().nullable().default(null),
})
export type CriterionResult = z.infer<typeof CriterionResult>

/** `studio/evidence/<task>/result.json` */
export const TaskEvidence = z.strictObject({
  task: z.string(),
  title: z.string(),
  module: z.string(),
  criteria: z.array(CriterionResult),
  checks: z.array(CheckResult),
  builtBy: z.strictObject({ model: z.string(), agentModel: z.string().nullable(), attempts: z.number().int().positive() }),
  costUsd: z.number().nullable(),
  /** Titles of the lessons and guides that the agent was given. */
  hints: z.array(z.string()).default([]),
  finishedAt: z.string(),
})
export type TaskEvidence = z.infer<typeof TaskEvidence>
