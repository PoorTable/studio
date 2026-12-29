import { expect, test } from '../support'

// They end on the states of components that a page doesn't show at first, so that the accessibility check sees them.
test('R2.1: a form says what is wrong', async ({ page }) => {
  await page.goto('/components')
  await page.getByRole('button', { name: 'Save it' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '3 fields need another look' })).toBeFocused()
})

test('R2.2: tabs work with the keyboard', async ({ page }) => {
  await page.goto('/components')
  await page.getByRole('tab', { name: 'This week' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tabpanel', { name: 'Last week' })).toHaveText('All done.')
})

test('R2.3: the menu opens and closes', async ({ page }) => {
  await page.goto('/components')
  const menu = page.getByRole('button', { name: 'Menu' })
  const today = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Today' })
  if (!await menu.isVisible()) return expect(today).toBeVisible()
  await menu.click()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await menu.click()
  await expect(today).toBeVisible()
})
