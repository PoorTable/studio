---
title: Go to another page after a change
library: next
major: 16
source: https://nextjs.org/docs/app/api-reference/functions/redirect
---
```ts
import { redirect } from 'next/navigation'

export async function addBooking(_: FormState, data: FormData): Promise<FormState> {
  const name = String(data.get('name') ?? '').trim()
  if (!name) return { errors: { name: 'Enter a name.' } }
  const id = insertBooking(name)
  revalidatePath('/', 'layout')
  redirect(`/bookings/${id}`)
}
```

- `redirect` works by throwing. Never call it inside `try`, because `catch` would swallow it. Nothing after it runs.
- It needs no `return`.
- In a click handler of a client component use `useRouter().push('/bookings')` from `next/navigation`.
- To send someone away from a page, call `redirect` in the page itself, before it returns anything.
