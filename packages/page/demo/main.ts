// Shows the page without any agent: `node packages/page/demo/main.ts`, with `states` or `empty` behind it for more.
import { servePage } from '../src/index.ts'
import { everyState, usualApps } from './apps.ts'
import { UNCHOSEN } from './content.ts'
import { demoSetup } from './setup.ts'
import { serveSites } from './site.ts'
import { demoStudio } from './studio.ts'

const which = process.argv[2] ?? 'usual'
const sites = await serveSites()
const apps = { usual: () => usualApps(sites.url), states: () => everyState(sites.url), empty: () => [] }[which]
if (!apps) {
  console.error('Choose one: nothing for three usual apps, "states" for an app in every other state, or "empty" for a first visit.')
  process.exit(2)
}
const setup = demoSetup({ isFresh: which === 'empty' })
const studio = demoStudio({ apps: apps(), site: sites.url, models: setup.models, ...(which === 'empty' && { defaults: UNCHOSEN }) })
const page = await servePage(studio, { setup, onNewAddress: (url) => console.log(`\nIf your browser doesn't know Studio any more, open this instead:\n${url}`) })
console.log(`Open this in your browser. It works once:\n${page.url}\n\nPress Ctrl+C to stop.`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await studio.close()
    await setup.close()
    await page.close()
    sites.close()
  })
}
