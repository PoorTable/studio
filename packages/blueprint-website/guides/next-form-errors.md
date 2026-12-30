---
title: A form that shows errors at its fields
library: next
major: 16
source: https://nextjs.org/docs/app/guides/forms
---
Use `Form` and the fields from `@/ui`. The action gets the last state and the form's data, and returns errors by field name or a message.

```ts
export async function addBooking(_: FormState, data: FormData): Promise<FormState> {
  const name = String(data.get('name') ?? '').trim()
  const guests = Number(data.get('guests'))
  const errors: Record<string, string> = {}
  if (!name) errors.name = 'Enter a name.'
  if (!Number.isInteger(guests) || guests < 1 || guests > 8) errors.guests = 'Enter a number from 1 to 8.'
  if (Object.keys(errors).length > 0) return { errors }
  insertBooking(name, guests)
  revalidatePath('/', 'layout')
  return { message: `The table for ${name} is booked.` }
}
```

- Return errors, don't throw them. A thrown error shows the error page.
- Every value in `FormData` is text or `null`. A checkbox that isn't ticked is missing, and one that is ticked is `'on'`.
- `Number('')` is `0`, so an empty field has to fail the check of its range or be checked before.
- The form keeps what was typed when there are errors, and empties itself when it worked.
