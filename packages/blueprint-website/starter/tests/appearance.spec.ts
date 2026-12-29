import { existsSync } from 'node:fs'
import { expect, test } from './support'
import { pages } from './support/pages'

for (const { path } of pages) {
  test(`${path} looks as it did`, async ({ page }, info) => {
    const name = `${path.slice(1).replaceAll('/', '-') || 'start'}.png`
    await page.goto(path)
    await page.evaluate(() => document.fonts.ready)
    if (existsSync(info.snapshotPath(name))) {
      await expect(page).toHaveScreenshot(name, { fullPage: true })
    } else {
      await page.screenshot({ path: info.snapshotPath(name), fullPage: true, animations: 'disabled' })
      info.annotations.push({ type: 'note', description: `${path} is new. Its first picture is in tests/appearance. Look at it before you commit it.` })
    }
  })
}
