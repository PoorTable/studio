# 17 Checks that hold

From the review of the website checks on 29 December 2026. Everything up to 9 was reproduced with real code. Line numbers are from commit bbf646f, below `packages/blueprint-website`.

1. **An acceptance test can forge its result** (`inside/test-words.ts:8`). `Object.entries(page)` leads to Playwright's inner parts, and from there a test can write into the page that it checks. Fix the cause, not this one way in: `page`, `context`, `browser`, locators and whatever comes from them may only be used by calling an allowed method on them or passing them to `expect`. They can't be handed to anything else, spread, taken apart, looped over, indexed or turned into text. `Object.*` works only on the test's own plain data. Correct decisions 58 and 62 in the report.
2. **A project's `.npmrc` can break installs for every app** (`src/install.ts:25`). Check the lock file first, install in a folder that holds only the two package files, use a fresh home for each install and share only the cache. Fail when a package that the lock file names isn't there. An empty result is never kept for later (`workshop.ts:58`).
3. **`.js` and `.jsx` files escape most checks** (`starter/checks/design.ts:19`, `imports.ts:24`, `src/checks/pages.ts:2`). Scope refuses every script that isn't `.ts` or `.tsx`, `.mjs`, `.cjs`, `.mts`, `.cts` and `.mdx` included, and a `route.ts` that wasn't planned.
4. **Pages that only show "Something went wrong" pass** (`inside/pages.spec.ts:7`). Fail on an error in the page's code, on the error page, on errors in the site's own output, and when the address reached isn't the one asked for, unless that redirect is meant. A page that is supposed to say "not found" stays possible.
5. **Tests that prove nothing are accepted.** Each acceptance test needs at least one positive expectation about something that the site didn't show before the feature. Say exactly that when it's missing.
6. **After a failed migration, the site goes on with old tables** (`starter/src/database.ts:44`).
7. **The project's own accessibility check never looks at the pages where acceptance tests end** (`starter/tests/support/index.ts:36`).
8. **A title with " › " never runs** (`src/checks/browser.ts:53`).
9. **`#add` in a link counts as a color** (`starter/checks/scripts.ts:27`). Also look for other false alarms: they cost the user money.
10. A slow computer uses up a try (`src/checks/site.ts:34`). A form can seem to do nothing (`starter/src/ui/form.tsx:44`). There's no skip link.
