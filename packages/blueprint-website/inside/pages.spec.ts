import { expect, test } from './support'
import { pages } from './support/pages'

for (const { path, file } of pages) {
  test(file, async ({ page }) => {
    const answer = await page.goto(path)
    expect(answer?.status(), `${path} answers with ${answer?.status()}.`).toBeLessThan(400)
  })
}
