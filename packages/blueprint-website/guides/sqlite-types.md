---
title: Yes and no, dates and money in SQLite
library: node
major: 24
source: https://nodejs.org/docs/latest-v24.x/api/sqlite.html
---
A value that goes into a query is text, a number or `null`.

- Yes or no is `INTEGER` with 0 and 1. Pass `isPaid ? 1 : 0`, because `true` fails in some versions of Node. When you read it, make it a boolean again: `isPaid: paid === 1`.
- **Never pass a `Date`. It's saved as `null` without an error.** Use text.
- A day is `TEXT` like `2026-03-28`, and a moment is `date.toISOString()`. Both sort correctly as text.
- `toISOString()` is in UTC, so near midnight its day is another one than on the wall. For the day at a place: `new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())`.
- Money is a whole number of cents.
- `undefined` fails. For "nothing" pass `null`.
- `row` gives `undefined` when there's nothing, and `rows` gives an empty list.
- End tables with `STRICT`, so that SQLite refuses text in a number column.
