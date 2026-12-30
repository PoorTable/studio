import { Mark } from './art.ts'
import { html } from './html.ts'
import { Icon, Logo } from './pieces.ts'
import { appLink, modelsLink, type Route } from './route.ts'
import type { Card } from './types.ts'

/** Every app, on the left of every screen. */
export function Strip({ apps, route }: { apps: Card[]; route: Route }) {
  const here = (on: boolean) => (on ? 'page' : undefined)
  const settingsOf = route.page === 'app' ? route.id : undefined
  return html`
    <nav class="strip" aria-label="Your apps">
      <a href="#/" class="place" aria-label="Studio home" title="Home" aria-current=${here(route.page === 'home')}><${Logo} /></a>
      ${apps.map((app) => html`
        <a key=${app.id} href=${appLink(app.id)} class="app" title=${app.name} aria-label=${app.needsYou ? `${app.name}, needs you` : app.name}
          aria-current=${here(route.page === 'app' && route.id === app.id)}>
          <${Mark} app=${app} />${app.needsYou && html`<span class="badge" aria-hidden="true"></span>`}
        </a>`)}
      <a href="#/new" class="place new" aria-label="New app" title="New app"><${Icon} name="plus" /></a>
      <a href=${modelsLink(settingsOf)} class="place" aria-label="Models and settings" title="Models and settings" aria-current=${here(route.page === 'models')}><${Icon} name="sliders" /></a>
      <a href="#/lessons" class="place" aria-label="Lessons" title="Lessons" aria-current=${here(route.page === 'lessons')}><${Icon} name="book" /></a>
    </nav>`
}
