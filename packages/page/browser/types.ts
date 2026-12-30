// Only types, so nothing of this reaches the browser. Not from the package's index, which also reads and writes files.
import type { Direction } from '../../project/src/look.ts'
import type { AppState, AppSummary, Waiting } from '../../project/src/studio.ts'
import type { Overall } from './results.ts'
import type { partsOf } from './words.ts'

export type { Brief, Question, Requirement } from '../../project/src/brief.ts'
export type { CheckName, CheckResult, CriterionResult, TaskEvidence } from '../../project/src/evidence.ts'
export type { ColorChange } from '../../project/src/contrast.ts'
export type { Direction } from '../../project/src/look.ts'
export type { Lesson } from '../../project/src/parts.ts'
export type { Action, AppState, Message, ModelChoice, ModelInfo, Settings, Stage, TaskState, Waiting } from '../../project/src/studio.ts'

export type { ModelSetup, Need, SetupAction, SetupState, TestKind, TestRun, Work } from '../../project/src/setup.ts'

/** One app on Home and in the strip. */
export interface Card extends AppSummary {
  waitingFor: Waiting['for'] | null
  parts: ReturnType<typeof partsOf> | null
  proven: Overall | null
  look: { background: string; primary: string; accent: string; corners: Direction['corners'] } | null
}

/** An address is null when the page mustn't show it. */
export type PageApp = Omit<AppState, 'look'> & { look: Omit<NonNullable<AppState['look']>, 'pages'> & { pages: (string | null)[] } | null }
