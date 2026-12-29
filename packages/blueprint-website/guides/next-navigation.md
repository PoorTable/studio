---
title: Links, and the address in client components
library: next
major: 16
source: https://nextjs.org/docs/app/getting-started/linking-and-navigating
---
- Going somewhere is a link, changing something is a button. Use `Link` from `@/ui`, or `<Button href="/bookings">` when it should look like a button.
- The links at the top of every page are in `src/app/site.ts`.
- To know the current address in a client component: `usePathname()` from `next/navigation`. A layout doesn't run again when someone goes to another page, so it can't know the address.
- To go somewhere after something has happened in the browser: `useRouter().push('/bookings')` from `next/navigation`. After a Server Action use `redirect` in the action instead.
- `useSearchParams()` is rarely needed. Read `searchParams` in the page and pass the value on.
- Links load their page ahead of time, so opening a page must never change data.
