import { test } from './support'
import { pages } from './support/pages'

// Whether the answer is the right one is up to Studio, which knows what the page is meant to do.
for (const { path, file } of pages) {
  test(file, async ({ page }, info) => {
    const answer = await page.goto(path)
    info.annotations.push({ type: 'studio-asked', description: JSON.stringify({ path, status: answer?.status() ?? 0 }) })
  })
}
