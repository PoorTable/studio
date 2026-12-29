import type { FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { BriefTab } from './brief.ts'
import { tintOf } from './colors.ts'
import { tell, useModels } from './connection.ts'
import { html } from './html.ts'
import { LookTab } from './look.ts'
import { Heading, Icon, Said } from './pieces.ts'
import { PreviewTab } from './preview.ts'
import { appLink, modelsLink, type Tab } from './route.ts'
import { Talk } from './talk.ts'
import { TestsTab } from './tests.ts'
import type { Action, ModelInfo, PageApp } from './types.ts'
import { dollars, list } from './words.ts'

/** Sends an action. False when Studio couldn't do it. */
export type Act = (action: Action) => Promise<boolean>

const NAMES: Record<Tab, string> = { brief: 'Brief', look: 'Look', preview: 'Preview', tests: 'Tests' }
/** Where each step happens. */
const STEP_TAB: Record<PageApp['step'], Tab> = { questions: 'brief', brief: 'brief', look: 'look', building: 'preview', done: 'tests' }

export function AppScreen({ app, tab: chosen }: { app: PageApp; tab: Tab | null }) {
  const { value: models } = useModels(app.settings)
  const [direction, setDirection] = useState(0)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const tab = chosen ?? STEP_TAB[app.step]

  const act: Act = async (action) => {
    setBusy(true)
    setProblem(null)
    try {
      await tell('POST', `/api/apps/${encodeURIComponent(app.id)}/act`, action)
      return true
    } catch (error) {
      setProblem((error as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const choose = (n: number) => {
    setDirection(n)
    if (tab !== 'look') location.hash = appLink(app.id, 'look')
  }

  const look = app.look?.proposal.directions[app.look.approved ?? direction]
  const Work: FunctionComponent<{ app: PageApp; act: Act; busy: boolean; direction: number; models: ModelInfo[] | null }> =
    { brief: BriefTab, look: LookTab, preview: PreviewTab, tests: TestsTab }[tab]
  return html`
    <div class="app">
      <${Top} app=${app} tab=${tab} />
      ${problem && html`<div class="notice" role="alert"><${Said}>${problem}<//><button type="button" class="plain" onClick=${() => setProblem(null)}>Close</button></div>`}
      <div class="sides">
        <${Talk} app=${app} tab=${tab} act=${act} busy=${busy} direction=${direction} choose=${choose} />
        <main id="work" class="side" tabindex="0" aria-label=${NAMES[tab]} style=${{ background: tab === 'brief' ? undefined : tintOf(look?.colors) }}>
          <${Work} app=${app} act=${act} busy=${busy} direction=${direction} models=${models} />
        </main>
      </div>
    </div>`
}

function Top({ app, tab }: { app: PageApp; tab: Tab }) {
  const { id, name, costUsd, sentTo, preview, settings: { limits } } = app
  const cost = costUsd === null ? 'No cost reported' : `${dollars(costUsd)}${limits.costUsd === null ? '' : ` of ${dollars(limits.costUsd)}`}`
  return html`
    <header class="top">
      <${Heading}><${Said}>${name}<//><//>
      <nav class="tabs" aria-label="Parts of this app">
        ${(Object.keys(NAMES) as Tab[]).map((each) => html`<a key=${each} href=${appLink(id, each)} aria-current=${each === tab ? 'page' : undefined}>${NAMES[each]}</a>`)}
      </nav>
      <div class="facts">
        <a href=${modelsLink(id)}><span class="hidden">Cost so far: </span>${cost}</a>
        <a href=${modelsLink(id)}>${sentTo.length > 0 ? html`<span class="muted">Goes to </span><${Said}>${list(sentTo)}<//>` : html`<${Icon} name="lock" size=${18} />Stays on this computer`}</a>
        ${preview && html`<a class="button dark" href=${preview} target="_blank" rel="noopener noreferrer"><${Icon} name="open" size=${18} />Open site</a>`}
      </div>
    </header>`
}
