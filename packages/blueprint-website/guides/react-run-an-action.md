---
title: Run a Server Action from a button or another control
library: react
major: 19
source: https://react.dev/reference/react/useTransition
---
Try `Form` from `@/ui` first. `<Form action={cancelBooking.bind(null, id)} submit="Cancel it" kind="danger" />` is a button that needs no code in the browser. For anything else, call the action inside a transition.

```tsx
'use client'

import { useTransition } from 'react'
import { Button } from '@/ui'
import { addGuest } from './actions'

export function AddGuest({ id }: { id: number }) {
  const [isPending, startTransition] = useTransition()
  return <Button disabled={isPending} onClick={() => startTransition(() => addGuest(id))}>One more guest</Button>
}
```

- Never call an action while rendering.
- `useFormState` is now `useActionState`, and it comes from `react`. The first argument of its action is the last state, and the form's data is the second.
- Something that can't be undone asks first. Use `Dialog` from `@/ui`.
