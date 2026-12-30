---
title: Fix 'Hydration failed': dates, times and random values
library: react
major: 19
source: https://react.dev/reference/react-dom/client/hydrateRoot
---
React makes a client component on the server first and again in the browser. Both must give the same text. `new Date()`, `Math.random()`, `window` and `localStorage` give something else in the browser.

- Work out dates and random values in the page, on the server, and pass the finished text on.
- Give the language and the time zone when you write a date, because the server's differ from the visitor's: `new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Europe/Berlin' }).format(date)`.
- Don't use `typeof window === 'undefined'` to show different things. Read `window` in a click handler or an effect.
- Ids for labels come from `useId()`.
- HTML that isn't allowed fails too, such as a `<div>` inside a `<p>` or a link inside a link.
