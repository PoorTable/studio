---
title: You rarely need useEffect
library: react
major: 19
source: https://react.dev/learn/you-might-not-need-an-effect
---
`useEffect` is only for things outside React, such as a timer, the size of the window or the focus.

- A value that follows from props or state: calculate it while rendering. `const total = items.length`, no state and no effect.
- Something that happens because of a click: do it in the click handler.
- Start again when another item is shown: give the component a key. `<BookingEditor key={booking.id} booking={booking} />`.
- Data: read it in the page and pass it on. Never `fetch` in an effect.
- When an effect starts something, it returns a function that stops it: `return () => clearInterval(timer)`. In development React runs every effect twice to show when that's missing.
- Keep the id of the chosen item in the state, not a copy of the item.
