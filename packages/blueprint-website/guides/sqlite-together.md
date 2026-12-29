---
title: Several changes that belong together
library: node
major: 24
source: https://www.sqlite.org/lang_transaction.html
---
Use `together` from `@/database`. If something throws, none of the changes stays.

```ts
import { change, row, together } from '@/database'

export function moveGuests(from: number, to: number): void {
  together(() => {
    const guests = row<{ guests: number }>('SELECT guests FROM bookings WHERE id = ?', from)?.guests ?? 0
    change('UPDATE bookings SET guests = guests + ? WHERE id = ?', guests, to)
    change('DELETE FROM bookings WHERE id = ?', from)
  })
}
```

- The function isn't `async`. With an `await` inside, the changes would no longer belong together.
- Don't call `together` inside `together`.
- Check first and change then, both inside, when two visitors could want the same thing: "is the table free?" and "book it".
- A `UNIQUE` in the table is safer than a check in the code.
