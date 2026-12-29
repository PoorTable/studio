---
title: Show a change at once, before it's saved
library: react
major: 19
source: https://react.dev/reference/react/useOptimistic
---
`Checkbox` from `@/ui` does this already. For other controls:

```tsx
const [shown, setShown] = useOptimistic(stars)
const [, startTransition] = useTransition()

const rate = (next: number) => startTransition(async () => {
  setShown(next)
  await saveStars(id, next)
})
```

- `stars` comes from the page as a prop, never from `useState`.
- Call `setShown` inside `startTransition`. Outside of it the value jumps back at once.
- When the action is done, the value from the page shows again. So the action has to save it and call `revalidatePath('/', 'layout')`.
- If saving fails, the old value comes back by itself.
