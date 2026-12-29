// Only types, so nothing of this reaches the browser. Not from the package's index, which also reads and writes files.
import type { Direction } from '../../project/src/look.ts'
import type { AppState, AppSummary, Waiting } from '../../project/src/studio.ts'

export type { Brief, Question, Requirement } from '../../project/src/brief.ts'
export type { CheckName, CheckResult, CriterionResult, TaskEvidence } from '../../project/src/evidence.ts'
export type { Direction } from '../../project/src/look.ts'
export type { Lesson } from '../../project/src/parts.ts'
export type { Action, AppState, Message, ModelChoice, ModelInfo, Settings, Stage, TaskState, Waiting } from '../../project/src/studio.ts'

/** One app on Home and in the strip. */
export interface Card extends AppSummary {
  waitingFor: Waiting['for'] | null
  parts: { done: number; all: number } | null
  /** Requirements that every test showed to work. */
  proven: { done: number; all: number } | null
  look: { background: string; primary: string; accent: string; corners: Direction['corners'] } | null
}

/** An address is null when the page mustn't show it. */
export type PageApp = Omit<AppState, 'look'> & { look: Omit<NonNullable<AppState['look']>, 'pages'> & { pages: (string | null)[] } | null }
