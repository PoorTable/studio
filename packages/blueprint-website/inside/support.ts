// Takes the place of the project's `tests/support` while Studio runs the tests. That one lies next to it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { errorsOf, hasStarted } from '../../.studio/page-errors'
import { pictureName, type BrowserOrder, type Seen } from '../../.studio/results'
import { noting, patient, takeNotes } from '../../.studio/trial'
import { accessibilityProblems, expect as asUsual, test as base } from './project'

export { followMenu } from './project'

const { trial, patienceMs } = JSON.parse(readFileSync('.studio/order.json', 'utf8')) as BrowserOrder
export const expect = trial ? noting(asUsual) : asUsual

const TALLEST = 4000
/** Pictures go into Git, so one full of photos shows only the first screen. */
const LARGEST = 3_000_000

/** Like the project's own `test`. Also keeps what the page looks like when a test has ended, and what went wrong in it. */
export const test = base.extend<{ seen: void }>({
  page: async ({ page }, run) => {
    if (trial) page.context().setDefaultTimeout(patienceMs)
    await run(trial ? patient(page) : page)
  },

  seen: [async ({ page }, run, info) => {
    if (trial) {
      takeNotes()
      await run()
      info.annotations.push({ type: 'studio-tried', description: JSON.stringify(takeNotes()) })
      return
    }
    const { file, project, titlePath } = info
    const name = pictureName(project.name, file.slice(file.lastIndexOf('/tests/') + 1), titlePath.slice(1).join(' › '))
    const path = join(process.env.TMPDIR!, 'pictures', name)
    if (project.name === 'recording') {
      await page.screencast.start({ path: `${path}.webm`, size: { width: 960, height: 600 } })
      await page.screencast.showActions({ duration: 500, style: { highlight: 'outline: 3px solid #2563eb' } })
    }
    const broken = errorsOf(page)
    await run()
    if (project.name === 'recording') {
      await new Promise((done) => setTimeout(done, 1000))
      await page.screencast.stop()
      return
    }
    const tell = (what: string, about: unknown) => info.annotations.push({ type: `studio-${what}`, description: JSON.stringify(about) })
    const isThere = page.url().startsWith('http')
    if (isThere) await hasStarted(page).catch(() => {})
    tell('broken', [...broken])
    if (info.errors.length > 0 || !isThere) return
    await page.evaluate(() => document.fonts.ready)
    const { width, height: screen } = page.viewportSize()!
    const { height, scrolled } = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, scrolled: scrollY }))
    const take = (tallest: number) => page.screenshot({ path: `${path}.png`, fullPage: true, animations: 'disabled', clip: { x: 0, y: 0, width, height: Math.min(height, tallest) } })
    if ((await take(TALLEST)).length > LARGEST) await take(screen)
    const main = await page.locator('main').first().boundingBox({ timeout: 1000 }).catch(() => null)
    const seen: Seen = { path: new URL(page.url()).pathname, main: main && { ...main, y: main.y + scrolled }, accessibility: await accessibilityProblems(page) }
    tell('seen', seen)
    tell('broken', [...broken])
  }, { auto: true }],
})
