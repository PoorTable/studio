import { CHECKS, type Checks } from '@studio/project'
import { missingBrowser } from './browser.ts'
import { confirmFailing } from './confirm.ts'
import { run } from './run.ts'
import { testFile } from './test-file.ts'

/** Decide whether an agent's work counts. They run in a copy that no agent can reach, and everything generated runs confined. */
export const checks: Checks = { names: CHECKS, missing: () => missingBrowser(), run, confirmFailing, testFile }
