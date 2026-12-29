// What the reporters tell Studio. This file loads nothing, because both sides use it.
import { createHash } from 'node:crypto'

export interface Failure {
  /** Null when it isn't known. */
  line: number | null
  text: string
}

export interface UnitResult {
  files: { file: string; state: string; failures: Failure[]; tests: { name: string; line: number | null; state: string; wantsFailure: boolean; failures: Failure[] }[] }[]
  errors: string[]
}

/** What the page showed when a test had ended. */
export interface Seen {
  /** Such as `/habits/1`. */
  path: string
  /** Where the page's own content is in the picture, without the header and the footer. */
  main: { x: number; y: number; width: number; height: number } | null
  accessibility: string[]
}

export interface BrowserTest {
  project: string
  file: string
  title: string
  line: number
  status: string
  wantsStatus: string
  /** The lines of the expectations that came true. */
  checks: number[]
  failures: Failure[]
  seen: Seen | null
  /** For a look at one page: its address, and the status that the site answered with. */
  asked: Asked | null
  /** What went wrong in the code of the pages that it opened. */
  broken: string[]
  /** Only after a trial run. */
  tried: Tried[]
}

export interface Asked { path: string; status: number }

/** An expectation, and whether it was true. */
export interface Tried { line: number; passed: boolean }

export interface BrowserResult { status: string; tests: BrowserTest[]; errors: (Failure & { file: string | null })[] }

/** What the browser is asked to do. */
export interface BrowserOrder {
  /** Patterns for `<file> <title>`. */
  tests: string[]
  /** Names of widths, or `recording`: runs them once, slow enough to follow, and records them. */
  projects: string[]
  /** Whether to look at every page with a fixed address as well. */
  pages: boolean
  /** How long to wait for something to appear. */
  patienceMs: number
  /** Stops after this many failures. */
  mostFailures: number
  /** Goes on after every failure, and tells which expectations are true: `tried`. */
  trial: boolean
}

export const WIDTH_OF: Record<string, number> = { '390 px': 390, '1280 px': 1280 }

/** The name of a test's picture or recording. Both sides work it out by themselves. */
export const pictureName = (project: string, file: string, title: string) => createHash('sha256').update(JSON.stringify([project, file, title])).digest('hex').slice(0, 32)
