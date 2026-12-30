---
title: Test queries and dates without a browser
library: vitest
major: 5
source: https://vitest.dev/guide/mocking/dates
---
Tests sit next to the code: `src/features/bookings/bookings.test.ts`. Every test file starts with an empty database with all tables. Tests in the same file share it.

```ts
import { afterEach, expect, test, vi } from 'vitest'
import { insertBooking, listBookings, today } from './bookings'

afterEach(() => vi.useRealTimers())

test('a booking is on the list', () => {
  insertBooking('Ana', 4)
  expect(listBookings()).toMatchObject([{ name: 'Ana', guests: 4 }])
})

test('the day is the one in Berlin', () => {
  vi.useFakeTimers({ now: new Date('2026-03-28T23:30:00Z') })
  expect(today()).toBe('2026-03-29')
})
```

- `test`, `expect` and `vi` are imported. They aren't global.
- Use the real database, not a stand-in for it.
- Test queries, calculations and rules here. What people see and click is tested in `tests/acceptance`.
- Server Actions call Next.js, so test the function that they call.
