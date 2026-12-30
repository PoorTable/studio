import { expect, followMenu, test } from '../support'

test('R1.1: a new habit is on the list and stays there', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('No habits yet')).toBeVisible()
  await page.getByLabel('Name').fill('Water the plants')
  await page.getByRole('button', { name: 'Add habit' }).click()
  await expect(page.getByRole('status')).toHaveText('Water the plants is on the list.')
  await expect(page.getByLabel('Name')).toHaveValue('')
  await page.reload()
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1)
})

test('R1.2: a habit without a name is not added', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add habit' }).click()
  await expect(page.getByRole('alert')).toContainText('One field needs another look')
  await expect(page.getByLabel('Name')).toHaveAccessibleDescription(/Enter a name/)
  await page.getByRole('link', { name: 'Name' }).click()
  await expect(page.getByLabel('Name')).toBeFocused()
})

test('R1.3: ticking a habit counts for the week', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Name').fill('Read')
  await page.keyboard.press('Enter')
  await page.getByRole('checkbox', { name: 'Read' }).check()
  await expect(page.getByText('Ticked 1 time in the last seven days.')).toBeVisible()
  await followMenu(page, 'Components')
  await followMenu(page, 'Today')
  await expect(page.getByRole('checkbox', { name: 'Read' })).toBeChecked()
})

test('R1.4: a deleted habit is gone', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Name').fill('Run')
  await page.getByRole('button', { name: 'Add habit' }).click()
  await page.getByRole('link', { name: 'Open' }).click()
  await expect(page).toHaveTitle(/^Run · /)
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog', { name: 'Delete Run?' }).getByRole('button', { name: 'Delete it' }).click()
  await expect(page.getByText('No habits yet')).toBeVisible()
  const gone = await page.goto('/habits/1')
  expect(gone?.status()).toBe(404)
})
