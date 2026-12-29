---
title: Error pages and loading states
library: next
major: 16
source: https://nextjs.org/docs/app/getting-started/error-handling
---
`src/app/error.tsx` and `src/app/not-found.tsx` are there and cover the whole site.

- Expected problems, such as a missing name or a table that's taken, aren't errors to throw. Return them from the action as `{ errors }` and show them.
- Throw only for things that should never happen. In the finished site the browser doesn't get the text of an error from the server, so never use `throw new Error('…')` to tell people something.
- A folder needs its own `error.tsx` only if it should say something else. It starts with `'use client'` and gets `{ error, retry }`.
- Reading from SQLite takes a moment too short to see, so don't add `loading.tsx` or `<Suspense>` for it. It would only flicker.
