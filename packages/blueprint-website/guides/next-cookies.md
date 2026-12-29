---
title: Remember something about a visitor with a cookie
library: next
major: 16
source: https://nextjs.org/docs/app/api-reference/functions/cookies
---
```ts
'use server'

import { cookies } from 'next/headers'

export async function chooseTable(table: string): Promise<void> {
  if (!['inside', 'garden'].includes(table)) return
  const store = await cookies()
  store.set('table', table, { httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 })
}
```

Read it in a page: `const table = (await cookies()).get('table')?.value`.

- `cookies()` is a promise. Await it before `.get` or `.set`.
- `.set` and `.delete` work in Server Actions and `route.ts` files only, never while a page is made.
- A visitor can change every cookie. Check its value each time you read it, and never keep in it who may do what.
- After `.set` in an action the open page updates by itself.
