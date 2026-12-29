---
title: Change data with a Server Action
library: next
major: 16
source: https://nextjs.org/docs/app/guides/server-actions
---
A Server Action is an async function in a file that starts with `'use server'`. Anyone can send a request to it with any values, whatever the page shows. So check every argument inside it, also ids that come from `.bind`.

```ts
'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/ui'
import { removeBooking } from './bookings'

export async function cancelBooking(id: number): Promise<FormState> {
  if (!Number.isInteger(id)) return {}
  removeBooking(id)
  revalidatePath('/', 'layout')
  return {}
}
```

- An action for `Form` returns a `FormState`: errors, a message, or `{}` when there's nothing to say. Other actions return nothing.
- To pass a value along: `action={cancelBooking.bind(null, booking.id)}`.
- A `'use server'` file may export async functions only. Put types, constants and SQL into other files.
- The browser sends actions one after the other. Several changes that belong together are one action.
- Return only what the page shows. The browser gets all of it.
