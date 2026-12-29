import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { BriefTab } from './brief.ts'
import { tintOf } from './colors.ts'
import { usedIds } from './brief-draft.ts'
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
  const { value: models } = useModels(JSON.stringify(app.settings))
  const [picked, setPicked] = useState(0)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const tab = chosen ?? STEP_TAB[app.step]
  // A new drawing can have fewer looks than the one before.
  const direction = app.look?.proposal.directions[picked] ? picked : 0

  useFocusKept(app.step === 'questions' ? 'talk' : 'work')
  useEffect(() => void usedIds(app), [app.brief, app.tasks])
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    // Without room beside the conversation, the work is far below, and a tap on a tab would seem to do nothing.
    if (asked > 0 && !matchMedia('(min-width: 930px)').matches) document.getElementById('work')?.scrollIntoView()
  }, [asked, tab])
  const showWork = ({ target }: Event) => { if ((target as Element).closest('a')?.hash.startsWith(`${appLink(app.id)}/`)) setAsked((n) => n + 1) }
  const arrived = useRef(() => {})
  useEffect(() => arrived.current(), [app])

  const acting = useRef(false)
  const act: Act = async (action) => {
    // The second of two quick clicks can come before the buttons are drawn as busy.
    if (acting.current) return false
    acting.current = true
    setBusy(true)
    setProblem(null)
    // What it changes arrives by itself a moment later. Until then, the old buttons are still there.
    const next = new Promise<void>((resolve) => { arrived.current = resolve })
    try {
      await tell('POST', `/api/apps/${encodeURIComponent(app.id)}/act`, action)
      await Promise.race([next, new Promise((resolve) => setTimeout(resolve, 500))])
      return true
    } catch (error) {
      setProblem((error as Error).message)
      return false
    } finally {
      acting.current = false
      setBusy(false)
    }
  }
  const choose = (n: number) => {
    setPicked(n)
    if (tab !== 'look') location.hash = appLink(app.id, 'look')
  }

  const look = app.look?.proposal.directions[app.look.approved ?? direction]
  const Work: FunctionComponent<{ app: PageApp; act: Act; busy: boolean; direction: number; models: ModelInfo[] | null }> =
    { brief: BriefTab, look: LookTab, preview: PreviewTab, tests: TestsTab }[tab]
  return html`
    <div class="app" onClick=${showWork}>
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

/** When a button is gone after its use, the focus goes to where things go on, rather than back to the start of the page. */
function useFocusKept(place: 'talk' | 'work') {
  const last = useRef<EventTarget | null>(null)
  useEffect(() => {
    const note = ({ target }: FocusEvent) => { last.current = target }
    addEventListener('focusin', note)
    return () => removeEventListener('focusin', note)
  }, [])
  useEffect(() => {
    if (document.activeElement === document.body && last.current instanceof Node && !last.current.isConnected) document.getElementById(place)?.focus({ preventScroll: true })
  })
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
