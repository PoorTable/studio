import { defineConfig, devices } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { BrowserOrder } from './results.ts'

const { tests, projects, pages, patienceMs, mostFailures } = JSON.parse(readFileSync(`${import.meta.dirname}/order.json`, 'utf8')) as BrowserOrder
const browser = { ...devices['Desktop Chrome'], channel: 'chromium-headless-shell' }
const [phone, wide] = [{ width: 390, height: 844 }, { width: 1280, height: 800 }]
const wanted = [...tests, ...(pages ? ['pages\\.spec\\.ts .*'] : [])]

/** All tests share one site and one database, so they run one after the other. */
export default defineConfig({
  testDir: '../tests',
  testMatch: ['acceptance/*.spec.ts', 'pages.spec.ts'],
  grep: new RegExp(`(?:${wanted.join('|') || '(?!)'})$`),
  outputDir: process.env.TMPDIR + '/output',
  reporter: './browser-reporter.ts',
  forbidOnly: true,
  workers: 1,
  retries: 0,
  maxFailures: mostFailures,
  timeout: 30_000,
  expect: { timeout: patienceMs },
  use: { baseURL: process.env.STUDIO_SITE, actionTimeout: patienceMs, navigationTimeout: 10_000, trace: 'off', screenshot: 'off', video: 'off' },
  projects: [
    { name: '390 px', use: { ...browser, viewport: phone, hasTouch: true } },
    { name: '1280 px', use: { ...browser, viewport: wide } },
    { name: 'recording', use: { ...browser, viewport: wide } },
  ].filter(({ name }) => projects.includes(name)),
})
