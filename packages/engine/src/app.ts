import type { CheckResult } from '@studio/project'
import type { Happening } from './events.ts'
import type { Options } from './options.ts'
import type { AppRecord } from './record.ts'
import type { Repository } from './repository.ts'
import type { Workshop } from './workshop.ts'

/** What a step needs to do its work. Everything it achieves goes through `append`. */
export interface App {
  options: Options
  folder: string
  /** Always up to date with the journal. */
  record: AppRecord
  repository: Repository
  workshop: Workshop
  /** Ends when the user pauses, or Studio stops. */
  signal: AbortSignal
  now(): Date
  /** Writes to the journal, then brings the record up to date. */
  append(...happenings: Happening[]): void
  /** Shows results of checks while they run. */
  showChecks(checks: CheckResult[]): void
}
