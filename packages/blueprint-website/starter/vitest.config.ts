import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    passWithNoTests: true,
    // Every test file starts with an empty database that is gone afterwards.
    env: { DATABASE_FILE: ':memory:' },
    reporters: ['./checks/unit-reporter.ts'],
  },
})
