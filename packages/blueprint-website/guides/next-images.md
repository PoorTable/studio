---
title: Show pictures
library: next
major: 16
source: https://nextjs.org/docs/app/getting-started/images
---
Put the file into `public/<feature>/` and use `Image` from `next/image`. It loads a fitting size and keeps the place free while loading.

```tsx
import Image from 'next/image'

<Image src="/garden.jpg" alt="Six tables under an apple tree" width={1200} height={800} className={styles.photo} />
```

- `width` and `height` are the size of the file in pixels, without `px`. They set the shape, and CSS sets the size on the page: `.photo { width: 100%; height: auto; }`.
- `alt` says what is on the picture. For decoration it's empty: `alt=""`.
- When it isn't as wide as the window, say so: `sizes="(min-width: 48rem) 50vw, 100vw"`.
- The big picture at the top of a page gets `preload`. The `priority` of older versions is out of date.
- No addresses of other servers. The site's own rules block them.
- Don't make up a file name. Use a picture that's in `public/`.
