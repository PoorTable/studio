// Takes the place of the project's `tests/support` while Studio runs the tests. That one lies next to it.
import { join } from 'node:path'
import { pictureName, type Seen } from '../../.studio/results'
import { accessibilityProblems, test as base } from './project'

export { expect, followMenu } from './project'

const TALLEST = 4000

/** Like the project's own `test`. Also keeps what the page looks like when a test has ended. */
export const test = base.extend<{ seen: void }>({
  seen: [async ({ page }, run, info) => {
    const { file, project, titlePath } = info
    const name = pictureName(project.name, file.slice(file.lastIndexOf('/tests/') + 1), titlePath.slice(1).join(' › '))
    const path = join(process.env.TMPDIR!, 'pictures', name)
    if (project.name === 'recording') {
      await page.screencast.start({ path: `${path}.webm`, size: { width: 960, height: 600 } })
      await page.screencast.showActions({ duration: 500, style: { highlight: 'outline: 3px solid #2563eb' } })
    }
    await run()
    if (project.name === 'recording') {
      await new Promise((done) => setTimeout(done, 1000))
      await page.screencast.stop()
      return
    }
    if (info.errors.length > 0 || !page.url().startsWith('http')) return
    await page.evaluate(() => document.fonts.ready)
    const { width } = page.viewportSize()!
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.screenshot({ path: `${path}.png`, fullPage: true, animations: 'disabled', clip: { x: 0, y: 0, width, height: Math.min(height, TALLEST) } })
    const seen: Seen = { path: new URL(page.url()).pathname, main: await page.locator('main').first().boundingBox({ timeout: 1000 }).catch(() => null), accessibility: await accessibilityProblems(page) }
    info.annotations.push({ type: 'studio-seen', description: JSON.stringify(seen) })
  }, { auto: true }],
})
