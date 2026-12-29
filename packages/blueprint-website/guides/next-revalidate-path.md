---
title: Show the new data after a change
library: next
major: 16
source: https://nextjs.org/docs/app/api-reference/functions/revalidatePath
---
Call `revalidatePath('/', 'layout')` in the Server Action after the change. The open page updates at once, and pages that were visited before are loaded again when someone goes back to them.

- `revalidatePath('/bookings/[id]')` does nothing. A path with a part in brackets needs a second argument: `revalidatePath('/bookings/[id]', 'page')`.
- Call it before `redirect`, because nothing after `redirect` runs.
- It works in Server Actions and in `route.ts` files, not in components.
- Don't call `router.refresh()` or `window.location.reload()` after an action.
- Don't copy data from the server into `useState`. The copy stays old when the page updates.
