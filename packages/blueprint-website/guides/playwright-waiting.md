---
title: Wait for the right thing in a test
library: playwright
major: 1
source: https://playwright.dev/docs/test-assertions
---
`click` and `fill` wait until the element is ready. `await expect(…)` on a locator or the page waits up to 5 seconds. So `waitForTimeout` is never needed.

```ts
await page.getByRole('button', { name: 'Book' }).click()
await expect(page.getByRole('status')).toHaveText('The table for Ana is booked.')
await page.reload()
await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1)
```

- `expect(await locator.count()).toBe(1)` and `expect(await locator.isVisible()).toBe(true)` look only once and fail now and then. Use `toHaveCount` and `toBeVisible`.
- After a click that saves something, wait for the message before you reload or go to another page.
- An error at a field: `await expect(page.getByLabel('Name')).toHaveAccessibleDescription(/Enter a name/)`.
- Every `expect` of this kind needs its `await`.
- Each test needs one that something new is there, such as the message above. `not.toBeVisible()`, `toHaveCount(0)` and `toHaveURL` alone pass on a broken page too. What it looks at comes from the page: `expect(Date.now())` shows nothing.
- `page.clock` changes the time in the browser only. The server keeps the real one, so work out days from today in the test.
