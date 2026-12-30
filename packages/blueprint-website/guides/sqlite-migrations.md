---
title: Make a table, and change it later
library: node
major: 24
source: https://www.sqlite.org/lang_altertable.html
---
Tables are made in `src/features/<name>/migrations/001-bookings.sql`. The file runs by itself, once, before the first query.

```sql
CREATE TABLE bookings (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  guests INTEGER NOT NULL CHECK (guests BETWEEN 1 AND 8),
  room INTEGER REFERENCES rooms (id) ON DELETE CASCADE
) STRICT;
```

- `id INTEGER PRIMARY KEY` counts by itself. SQLite has no `SERIAL`, `VARCHAR` or `BOOLEAN` in `STRICT` tables.
- Say what happens when the owner goes: `ON DELETE CASCADE` or `ON DELETE SET NULL`.
- Never edit a file that has run. Add `002-….sql`.
- A new column: `ALTER TABLE bookings ADD COLUMN note TEXT NOT NULL DEFAULT ''`. `NOT NULL` needs a default, and `UNIQUE` can't be added this way. Use `CREATE UNIQUE INDEX`.
- Any other change: make `new_bookings`, copy the rows with `INSERT INTO … SELECT`, drop `bookings`, then rename `new_bookings`. In this order, nothing that belongs to the rows is lost.
- Don't write `BEGIN` or `COMMIT`. Each file is all or nothing already.
