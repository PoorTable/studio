import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PORT ?? 3210)
const DATABASE_FILE = 'data/test/site.db'
process.env.DATABASE_FILE = DATABASE_FILE

/** Tests run against the built site with a database of their own, on a phone and on a wide screen. */
export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  snapshotPathTemplate: 'tests/appearance/{projectName}-{platform}/{arg}{ext}',
  reporter: './checks/browser-reporter.ts',
  forbidOnly: true,
  // All tests share one site and one database.
  workers: 1,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    actionTimeout: 5_000,
    navigationTimeout: 10_000,
  },
  projects: [
    { name: 'phone', use: { ...devices['Desktop Chrome'], channel: 'chromium-headless-shell', viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'wide', use: { ...devices['Desktop Chrome'], channel: 'chromium-headless-shell', viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `rm -rf data/test && next build && next start --hostname 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    env: { DATABASE_FILE },
    timeout: 180_000,
    stderr: 'pipe',
  },
})
