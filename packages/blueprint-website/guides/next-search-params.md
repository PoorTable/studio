---
title: Filter, sort or search with the address, such as /bookings?day=monday
library: next
major: 16
source: https://nextjs.org/docs/app/api-reference/file-conventions/page
---
Keep a filter in the address, so that a link to it works and the back button does what people expect. The page gets it as `searchParams`, which is a promise.

```tsx
export default async function BookingsPage({ searchParams }: PageProps<'/bookings'>) {
  const { day } = await searchParams
  const bookings = listBookings(typeof day === 'string' ? day : undefined)
  return <Page title="Bookings"><BookingList bookings={bookings} /></Page>
}
```

- A value can be text, a list (`?day=a&day=b`) or `undefined`. Check it before you use it, because anyone can type anything there.
- To change the filter, use links: `<Link href="/bookings?day=monday">Monday</Link>`. Use `encodeURIComponent` for words that people typed.
- A layout doesn't get `searchParams`. Read them in the page and pass them on.
