import { z } from 'zod'

const words = z.string().trim().min(1).max(500)
const slug = z.string().regex(/^[a-z][a-z0-9-]*$/, 'Use small letters, digits and dashes.')

/** `studio/architecture.yaml`: one module for each folder in `src/features`. */
export const Architecture = z.strictObject({
  modules: z.array(z.strictObject({
    name: slug,
    purpose: words,
    /** Other modules it may use, through their `index.ts` only. */
    uses: z.array(slug).default([]),
  })).min(1),
})
export type Architecture = z.infer<typeof Architecture>

/** Names that the tests and the screens agree on before either is written. */
export const ScreenName = z.strictObject({
  /** An ARIA role: button, link, textbox, heading ... */
  role: words,
  name: words,
  /** The page it's on. */
  page: words,
})

export const Task = z.strictObject({
  id: z.string().regex(/^T\d+$/),
  title: words,
  module: slug,
  /** The criteria it makes true. */
  criteria: z.array(z.string().regex(/^R\d+\.\d+$/)).min(1),
  /** What to build, for an agent that sees nothing but this task. */
  details: z.string().trim().min(1).max(4000),
  /** Pages it may add or change besides its own module folder, such as `src/app/contact/page.tsx`. */
  files: z.array(z.string().regex(/^src\/app\/[^.][^\s]*$/)).default([]),
  names: z.array(ScreenName).default([]),
  dependsOn: z.array(z.string().regex(/^T\d+$/)).default([]),
  /** New packages and shared components have to be listed here, or the checks refuse them. */
  packages: z.array(words).default([]),
  components: z.array(z.string().regex(/^[A-Z][A-Za-z0-9]*$/)).default([]),
})
export type Task = z.infer<typeof Task>

/** `studio/plan.yaml` */
export const Plan = z.strictObject({ tasks: z.array(Task).min(1) }).superRefine(({ tasks }, context) => {
  const earlier = new Set<string>()
  for (const { id, dependsOn } of tasks) {
    if (earlier.has(id)) context.addIssue(`${id} is used twice.`)
    for (const other of dependsOn) if (!earlier.has(other)) context.addIssue(`${id} depends on ${other}, which doesn't come before it.`)
    earlier.add(id)
  }
})
export type Plan = z.infer<typeof Plan>
