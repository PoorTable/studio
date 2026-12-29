import { expectAccessible, test } from './support'
import { pages } from './support/pages'

for (const { file, path } of pages) {
  test(`${path} is accessible`, async ({ page }) => {
    await page.goto(path)
    await expectAccessible(page, file)
  })
}
