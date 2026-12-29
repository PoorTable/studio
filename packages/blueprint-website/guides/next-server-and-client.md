---
title: What needs 'use client', and what can be passed to it
library: next
major: 16
source: https://nextjs.org/docs/app/getting-started/server-and-client-components
---
Components run on the server unless their file, or a file that imports them, starts with `'use client'`. Server components can read the database. Client components can use `useState`, `onClick` and the browser.

- Put `'use client'` into the smallest component that needs it, never into a page.
- A file with `'use client'` can't import `@/database` or a file that does. Read the data in the page and pass it on. Take types with `import type`.
- Pass only plain data: text, numbers, lists, objects, dates, and Server Actions. Other functions can't be passed: `onClick={() => …}` in a page fails.
- Pass only the fields that are shown. The browser can see everything that is passed.
- A client component can show server components that it gets as `children`.
- Many components in `@/ui` have the state already: `Form`, `Dialog`, `Tabs`, `Checkbox`. A page can use them without `'use client'`.
