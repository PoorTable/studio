---
title: Read and change data with SQL
library: node
major: 24
source: https://nodejs.org/docs/latest-v24.x/api/sqlite.html
---
Use the helpers from `@/database`, in a feature. They aren't async, so there's no `await`.

```ts
import { change, row, rows } from '@/database'

export interface Booking { id: number; name: string; guests: number }

export function listBookings(): Booking[] {
  return rows('SELECT id, name, guests FROM bookings ORDER BY name')
}

export function findBooking(id: number): Booking | undefined {
  return row('SELECT id, name, guests FROM bookings WHERE id = ?', id)
}

export function insertBooking(name: string, guests: number): number {
  return change('INSERT INTO bookings (name, guests) VALUES (?, ?)', name, guests).id
}
```

- Every value is a `?`. Never build SQL with `${…}`.
- Text in SQL has single quotes. Double quotes are for names of columns.
- Part of a word: `WHERE name LIKE '%' || ? || '%'`.
- A list of ids: `WHERE id IN (SELECT value FROM json_each(?))` with `JSON.stringify(ids)`.
- One query with `JOIN` or `count(*)` is better than a query for each row.
- "Only if it isn't there yet": `INSERT … ON CONFLICT DO NOTHING`, and look at `.changed`, because `.id` is an old one then.
