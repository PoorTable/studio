import type { ViteUserConfig } from 'vitest/config'
import project from '../vitest.config.ts'
import Reporter from './unit-reporter.ts'

const { test, ...settings } = project as ViteUserConfig

/** The project's own settings, with Studio's reporter. Only the process that starts the tests reads this file. */
export default {
  ...settings,
  root: process.cwd(),
  cacheDir: '.studio/cache',
  test: { ...test, reporters: [new Reporter()], includeTaskLocation: true, allowOnly: false, passWithNoTests: true, expect: { requireAssertions: true }, testTimeout: 20_000, hookTimeout: 20_000 },
} satisfies ViteUserConfig
