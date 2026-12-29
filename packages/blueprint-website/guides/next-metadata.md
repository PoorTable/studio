---
title: Titles and descriptions of pages
library: next
major: 16
source: https://nextjs.org/docs/app/getting-started/metadata-and-og-images
---
Every page has a title of its own. The layout adds the name of the site, so don't repeat it.

```tsx
export const metadata: Metadata = { title: 'Bookings' }
```

When the title depends on data:

```tsx
export async function generateMetadata({ params }: PageProps<'/bookings/[id]'>): Promise<Metadata> {
  const { id } = await params
  return { title: findBooking(Number(id))?.name }
}
```

- `import type { Metadata } from 'next'`.
- It works in pages and layouts without `'use client'` only.
- Export either `metadata` or `generateMetadata` from a file, never both.
- Don't use `next/head`, and don't write a `<head>`.
- The start page has the site's name as its title already.
