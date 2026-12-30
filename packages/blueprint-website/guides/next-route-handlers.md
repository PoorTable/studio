---
title: Offer a file or data at an address with route.ts
library: next
major: 16
source: https://nextjs.org/docs/app/getting-started/route-handlers
---
Pages read data directly and Server Actions change it, so the site needs no API of its own. Use `route.ts` for things that aren't pages, such as a file to download or a calendar feed. The plan has to list the file with its whole path, or Studio refuses it.

```ts
import { listBookings } from '@/features/bookings'

export function GET(): Response {
  const lines = listBookings().map(({ name, guests }) => `"${name.replaceAll('"', '""')}",${guests}`)
  return new Response(['name,guests', ...lines].join('\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="bookings.csv"' },
  })
}
```

This is `src/app/bookings/export/route.ts`, at `/bookings/export`.

- A folder can't have both `route.ts` and `page.tsx`.
- Export functions named `GET`, `POST` and so on. There's no default export.
- For parts of the address: `(request: Request, { params }: RouteContext<'/bookings/[id]/export'>)`, and `await params`.
- A `GET` must not change anything.
