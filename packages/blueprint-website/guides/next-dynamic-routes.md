---
title: A page for each item, such as /bookings/12, and what to do when it doesn't exist
library: next
major: 16
source: https://nextjs.org/docs/app/api-reference/file-conventions/dynamic-routes
---
The folder name is in square brackets: `src/app/bookings/[id]/page.tsx`. `params` is a promise, and its values are always text.

```tsx
import { notFound } from 'next/navigation'
import { Page } from '@/ui'
import { findBooking } from '@/features/bookings'

export default async function BookingPage({ params }: PageProps<'/bookings/[id]'>) {
  const { id } = await params
  const booking = findBooking(Number(id)) ?? notFound()
  return <Page title={booking.name} />
}
```

- `PageProps` needs no import. Next.js makes it from the folders, and `npm run check:code` makes it for new pages too. Leave out folders in round brackets.
- `notFound()` shows `src/app/not-found.tsx` with status 404. It throws, so it needs no `return` and must not be inside `try`. Call it in the page, before anything is returned.
- `/bookings/abc` gives `NaN`. SQLite finds no row for it, so it ends there too.
- An empty list isn't "not found". Show `EmptyState` from `@/ui`.
- Don't add `generateStaticParams`. Pages here are made for each visit.
