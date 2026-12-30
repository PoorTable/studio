import type { Blueprint } from '@studio/project'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checks } from './checks/index.ts'
import { components } from './components.ts'
import { create } from './create.ts'
import { guides } from './guides.ts'
import { install } from './install.ts'
import { addLookPages, applyLook } from './look/apply.ts'
import { FONTS } from './look/fonts.ts'
import { lookProblems } from './look/problems.ts'
import { serve } from './serve.ts'
import { STARTER } from './starter.ts'

export { browserProblem, GET_BROWSER } from './checks/browser.ts'

/** Websites with Next.js. `home` is Studio's own folder, where npm's cache goes. */
export function websiteBlueprint({ home }: { home: string }): Blueprint {
  return {
    id: 'website',
    label: 'Website',
    fonts: FONTS.map(({ name, use }) => ({ name, use })),
    components,
    guides,
    create,
    install: (folder, signal) => install(home, folder, signal),
    lookProblems,
    applyLook,
    addLookPages,
    serve,
    rules: readFileSync(join(STARTER, 'AGENTS.md'), 'utf8'),
    checks,
  }
}
