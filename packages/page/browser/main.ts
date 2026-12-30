import { render } from 'preact'
import { useEffect } from 'preact/hooks'
import { AppScreen } from './app.ts'
import { useStudio, type Link } from './connection.ts'
import { Home } from './home.ts'
import { html } from './html.ts'
import { LessonsScreen } from './lessons.ts'
import { ModelsScreen } from './models.ts'
import { Heading } from './pieces.ts'
import { useRoute } from './route.ts'
import { Strip } from './strip.ts'
import { studioApp } from './window.ts'

function Studio() {
  const route = useRoute()
  const { link, home, app } = useStudio('id' in route ? route.id : null)
  const needy = home?.apps.filter(({ needsYou }) => needsYou).length ?? 0
  const place = route.page === 'app' ? (app?.name ?? 'App') : { home: 'Home', models: 'Models', lessons: 'Lessons' }[route.page]
  useEffect(() => { document.title = `${needy > 0 ? `(${needy}) ` : ''}${place} · Studio` }, [needy, place])
  useEffect(() => {
    // From the first change of screen on, the heading of each new one gets the focus.
    const moved = () => { document.body.dataset.moved = 'yes' }
    addEventListener('hashchange', moved)
    return () => removeEventListener('hashchange', moved)
  }, [])

  if (!home) return link === 'opening' || link === 'open' ? html`<p class="opening" role="status">Opening Studio</p>` : html`<${Lost} link=${link} />`
  const screen = () => {
    if (route.page === 'home') return html`<${Home} home=${home} fresh=${route.fresh} />`
    if (route.page === 'lessons') return html`<${LessonsScreen} home=${home} />`
    if (route.page === 'models' && route.id === null) return html`<${ModelsScreen} key="" home=${home} app=${null} setup=${route.setup} />`
    if (app === undefined) return html`<p class="opening" role="status">Opening the app</p>`
    if (app === null) return html`<main id="work" class="home"><section class="start"><${Heading} class="title">This app isn't here<//><p>It may have been moved or removed. <a href="#/">See all your apps</a></p></section></main>`
    if (route.page === 'models') return html`<${ModelsScreen} key=${app.id} home=${home} app=${app} />`
    return html`<${AppScreen} key=${app.id} app=${app} tab=${route.tab} />`
  }
  return html`
    <button type="button" class="skip" onClick=${skip}>Skip to the work</button>
    ${(link === 'lost' || link === 'ended') && html`<${Lost} link=${link} />`}
    <div class="shell"><${Strip} apps=${home.apps} route=${route} />${screen()}</div>`
}

function skip() {
  const work = document.getElementById('work')
  if (!work?.hasAttribute('tabindex')) work?.setAttribute('tabindex', '-1')
  work?.focus()
}

function Lost({ link }: { link: Link }) {
  // Studio's own window says more as soon as it knows what happened.
  if (studioApp) return html`<div class="lost" role="alert"><strong>Lost the connection to Studio.</strong> ${link === 'ended' ? 'Quit Studio and open it again. Your apps are still there.' : 'Trying again.'}</div>`
  return html`
    <div class="lost" role="alert">
      ${link === 'ended'
        ? html`<strong>Studio doesn't know this page any more.</strong> Open the newest address that your terminal shows. If Studio isn't running, start it with <code>studio</code>.`
        : html`<strong>Lost the connection to Studio.</strong> Trying again. If you stopped it, start it in your terminal with <code>studio</code>. It goes on where it was.`}
    </div>`
}

const page = document.getElementById('page')!
page.replaceChildren()
render(html`<${Studio} />`, page)
