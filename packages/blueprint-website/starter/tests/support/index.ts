import AxeBuilder from '@axe-core/playwright'
import { test as base, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { backup } from 'node:sqlite'
import { migrate, open } from '../../src/database'

export { expect } from '@playwright/test'

/** Like Playwright's own `test`. Every test starts with the data that the migrations put into the database, and nothing else. */
export const test = base.extend<{ freshData: void; accessible: void }>({
  freshData: [async ({}, run) => {
    const file = process.env.DATABASE_FILE!
    mkdirSync(dirname(file), { recursive: true })
    const fresh = open(':memory:')
    migrate(fresh)
    // The running site has this file open, and sees the new content.
    await backup(fresh, file)
    fresh.close()
    await run()
  }, { auto: true }],

  // Next.js tells screen readers about page changes with an alert of its own. Hidden here, so that
  // `getByRole('alert')` finds only what the site says.
  page: async ({ page }, run) => {
    await page.addInitScript(() => {
      const attachShadow = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (init) {
        return attachShadow.call(this, this.localName === 'next-route-announcer' ? { ...init, mode: 'closed' } : init)
      }
    })
    await run(page)
  },

  // For `npm run check:accessibility`, which also looks at every page that an acceptance test ends on.
  accessible: [async ({ page }, run, { status }) => {
    await run()
    if (process.env.CHECK === 'accessibility' && status === undefined && page.url() !== 'about:blank') await expectAccessible(page)
  }, { auto: true }],
})

/** Follows a link at the top of the page. On a phone it opens the menu first. */
export async function followMenu(page: Page, link: string): Promise<void> {
  const menu = page.getByRole('banner').getByRole('button', { name: 'Menu' })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: link, exact: true }).click()
}

/** Fails for everything on the page that breaks WCAG 2.1 AA and that a program can find. */
export async function expectAccessible(page: Page, file?: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const found = violations.flatMap(({ id, help, nodes }) => nodes.map(({ html, failureSummary }) => {
    const advice = failureSummary?.split('\n').slice(1).join(' ') || help
    return `${file ? `${file}:1 ` : ''}${help} (${id}): ${html.slice(0, 200)} ${advice}`
  }))
  base.expect.soft(found, found.join('\n')).toEqual([])
}
