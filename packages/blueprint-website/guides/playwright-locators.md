---
title: Find things on a page in a test
library: playwright
major: 1
source: https://playwright.dev/docs/locators
---
Import `test` and `expect` from `../support`, never from `@playwright/test`. It starts every test with an empty site.

Find things the way people do: `page.getByRole('button', { name: 'Book' })`, `page.getByLabel('Name')`, `page.getByText('No bookings yet')`. No CSS classes and no `nth-child`.

- A name also matches a part of the text, in any case: `Book` finds "Book" and "All bookings". Add `exact: true` when both are there.
- An action fails with "strict mode violation" when it resolved to more than one element. Search inside something: `page.getByRole('dialog', { name: 'Cancel it?' }).getByRole('button', { name: 'Yes' })`.
- The links at the top are list items too, so count inside the page: `page.getByRole('main').getByRole('listitem')`.
- One row: `page.getByRole('listitem').filter({ hasText: 'Ana' })`.
- On a phone the links at the top are in a menu. `followMenu(page, 'Bookings')` from `../support` opens it when it has to.
- What isn't visible isn't found by role.
- Only call methods on `page` and on locators, or give them to `expect` and `followMenu`. Studio refuses a test that does anything else with them.
