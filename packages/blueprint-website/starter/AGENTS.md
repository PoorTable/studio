# Rules for this website

For everyone who changes it, people and agents. `npm run check` tests most of them and says what to do instead.

**What it's built with.** Next.js 16.5 with the App Router, React 19, strict TypeScript, Node's own SQLite, CSS modules. Versions are exact. Add no package. When you aren't sure how something works in this version, read `node_modules/next/dist/docs`.

## Where things go

- `src/features/<name>/` holds one part of the site: its queries, actions, components, styles, tests and `migrations/`. `index.ts` exports what others may use, and nothing else in the folder is imported from outside.
- `src/app/` has the pages. A page gets data from features, passes it on as props and puts components together. No SQL and no styles.
- `src/app/site.ts` has the links at the top, the line at the bottom and the description.
- `src/ui/` has the shared components. `src/ui/index.ts` lists them, and each one says above its code how to use it. It knows nothing about features.
- `studio/architecture.yaml` says which feature may use which. When a feature needs data from one that it may not use, the page gets the data and passes it on.
- `tests/acceptance/` says what the site has to do. Don't change these tests to make them pass.

Import with `@/ui`, `@/features/<name>` and `@/database`, and with `./file` inside a feature. File names are lowercase with dashes: `habit-list.tsx`.

## Data

- Only features use `@/database`: `rows`, `row`, `change` and `together`. Put values in as `?`, never into the text of the SQL.
- Tables are made in `src/features/<name>/migrations/001-….sql`, and they run by themselves. Never edit one that has run. Add the next number.
- Pages are server components and read data directly: `const habits = listHabits()`. No `fetch` and no API routes for the site's own data.
- Data changes in Server Actions, in a file that starts with `'use server'`. Each one checks all of its input first, because anyone can call it with anything. After a change it calls `revalidatePath('/', 'layout')`.
- `'use client'` goes only into the small component that needs a click or a state.

## Look

- Build with the components from `@/ui`. Outside `src/ui` there's no `<button>`, `<a>`, `<input>`, `<form>` or `<table>`.
- Styles go into a `.module.css` file next to the component. Colors, fonts, sizes and distances are always tokens: `var(--space-4)`. All of them are in `src/ui/tokens.css`. To change one, edit `studio/design/tokens.json` and run `npm run tokens`.
- Write styles for a phone first, then add `@media (min-width: 48rem)` for wide screens.
- Every page has one `Page`, and one main heading that comes from it or from its `Hero`. Say something useful when a list is empty.
- Words follow `studio/design/brand.md`. Pictures and other files to show go into `public/<feature>/`. Nothing is loaded from another server.

## Acceptance tests

- `tests/acceptance/R1.spec.ts` has the tests of requirement R1. A title starts with its criterion: `test('R1.2: a name is needed', async ({ page }) => { … })`.
- Import `test`, `expect` and `followMenu` from `../support`, and nothing else. Every test starts with an empty site, on a phone and on a wide screen.
- Do what a visitor does: `page.goto('/shop')`, `getByRole`, `fill`, `click`. No `evaluate`, no `route`, no `waitForTimeout`, no `try`, no `.only` and no `.skip`.
- Look at the result with `await expect(…)`, at both widths, and end on the page that shows it.
- Every test expects at least one thing to be there that the site didn't show before, such as the message or the new row. What is missing, the address and the menu don't count, and neither does anything that the clock or chance decides. They may make up what a test types in.
- `page`, locators and what they return are only for calling their methods and for `expect(…)`: no `Object.keys(page)`, no `${page}`, no spreading, and no handing them to other code.

## Before you're done

Run `npm run check`. It has to pass. Fix the cause of a problem and never the check: leave `checks/`, `eslint.config.js` and the other settings as they are. No leftovers: no unused code, no `console.log`, no comments that repeat the code.
