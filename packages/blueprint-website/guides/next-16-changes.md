---
title: What changed in Next.js 16 that older examples get wrong
library: next
major: 16
source: https://nextjs.org/docs/app/guides/upgrading/version-16
---
- `params`, `searchParams`, `cookies()` and `headers()` are promises. Always `await` them. Reading them without `await` no longer works.
- `middleware.ts` is now `proxy.ts`, and its function is called `proxy`.
- `next lint` is gone. This project runs ESLint in `npm run check:code`.
- `revalidateTag('x')` needs a second argument. Here `revalidatePath('/', 'layout')` is enough.
- `useRouter`, `usePathname`, `redirect` and `notFound` come from `next/navigation`, never from `next/router`.
- There is no `getServerSideProps`, `getStaticProps` or `pages/` folder. A page is an `async` function that reads its data itself.
- `error.tsx` gets `{ error, retry }`.
- A parallel route (`@name`) needs a `default.tsx`.
