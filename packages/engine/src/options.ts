import type { JobResult } from '@studio/agents'
import type { Blueprint, Knowledge, ModelChoice, ModelInfo } from '@studio/project'

export interface AgentJob {
  workingCopy: string
  prompt: string
  timeLimitMs: number
  /** Whether the job may download packages. True only when the plan adds some. */
  allowPackages: boolean
  signal: AbortSignal
}

/** Everything the engine needs from outside, so that tests can replace it. */
export interface Options {
  /** Studio's own folder, `~/.studio`. */
  home: string
  /** Where new apps go. */
  projects: string
  blueprint: Blueprint
  knowledge: Knowledge
  /** Gives an agent one job in a confined copy. May throw when the agent can't be started, with a message for the user. */
  agent(choice: ModelChoice, job: AgentJob): Promise<JobResult>
  models(): Promise<ModelInfo[]>
  isCloud(choice: ModelChoice): boolean
  /** How much text the model takes, in tokens. Null when unknown. */
  contextOf(choice: ModelChoice): Promise<number | null>
  /** Writes the report pages into a copy of the project, once everything is built. */
  report?(project: string): Promise<unknown>
  now?(): Date
}
