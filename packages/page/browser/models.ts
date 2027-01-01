import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { changeChoices, choiceOf, localId, localNames, onlyModel, STAGE_IDS, TRIES } from './choices.ts'
import { tell, type Overview, type SetupAnswer, Unsure, useSetup } from './connection.ts'
import { html } from './html.ts'
import { Heading, Icon, Said, Switch } from './pieces.ts'
import { modelsLink, setupLink } from './route.ts'
import { ModelSetupPanel, Tools } from './setup.ts'
import { read, write } from './stored.ts'
import type { ModelInfo, PageApp, Settings, Stage } from './types.ts'
import { studioApp } from './window.ts'
import { companies, count, duration, list, modelName, STAGES } from './words.ts'

const NOBODY = ''

/** Why a change wasn't kept, for the place where the user made it. */
interface Wrong { at: string; text: string }
type Save = (settings: Settings, at: string) => Promise<boolean>
type Part = { settings: Settings; models: ModelInfo[]; save: Save; wrong: Wrong | null; refuse(at: string, text: string): void }

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Models and settings: of one app, or of all new ones. */
export function ModelsScreen({ home, app, setup: asked = null }: { home: Overview; app: PageApp | null; setup?: string | null }) {
  const answered = useSetup()
  const { models, setup, reload } = answered
  const isThere = Boolean(models && setup)
  useEffect(() => { if (isThere && asked === 'tools') document.getElementById('tools')?.scrollIntoView() }, [isThere, asked])
  const saved = app ? app.settings : home.defaults
  // What the user chose shows at once, but only for as long as it's on its way. After that, only what Studio has counts.
  const [sending, setSending] = useState<Settings | null>(null)
  const [answer, setAnswer] = useState<'saved' | Wrong | null>(null)
  const settings = sending ?? saved
  const last = useRef(0)
  const over = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(over.current), [])

  const save: Save = async (next, at) => {
    const own = last.current += 1
    clearTimeout(over.current)
    setSending(next)
    setAnswer(null)
    try {
      if (app) await tell('POST', `/api/apps/${encodeURIComponent(app.id)}/act`, { do: 'settings', settings: next })
      else await tell('PUT', '/api/defaults', next)
      if (own !== last.current) return true
      setAnswer('saved')
      // The new state follows by itself a moment later.
      over.current = setTimeout(() => setSending(null), 500)
      return true
    } catch (error) {
      // A later change contains this one, so its answer counts for both.
      if (own !== last.current) return false
      setSending(null)
      setAnswer({ at, text: error instanceof Unsure ? error.message : `Not saved. ${(error as Error).message}` })
      return false
    }
  }
  const part = { settings, save, wrong: answer === 'saved' ? null : answer, refuse: (at: string, text: string) => setAnswer({ at, text }) }

  const name = app?.name ?? 'new apps'
  return html`
    <main id="work" class="models">
      <div class="heading wide">
        <${Heading} class="title">Models<//>
        <div class="row">
          <span role="status" class="muted">${answer === 'saved' && 'Saved'}</span>
          <label for="which">Settings for</label>
          <select id="which" value=${app?.id ?? NOBODY} onChange=${(event: TargetedEvent<HTMLSelectElement>) => { location.hash = modelsLink(event.currentTarget.value || undefined) }}>
            ${home.apps.map((each) => html`<option value=${each.id}>${each.name}</option>`)}
            <option value=${NOBODY}>All new apps</option>
          </select>
        </div>
      </div>
      <${ModelTable} answer=${answered} asked=${asked} />
      ${setup && html`<${Tools} setup=${setup} reload=${reload} />`}
      ${models && html`
        <div class="settings">
          <${Work} ...${part} models=${models} name=${name} />
          <${Reach} ...${part} models=${models} app=${app} />
        </div>`}
    </main>`
}

function NotKept({ wrong, at }: { wrong: Wrong | null; at: string }) {
  return wrong?.at === at && html`<${Said} class="warn not-kept"><span role="alert">${wrong.text}</span><//>`
}

const ABOUT_KEYS = studioApp
  ? html`Studio encrypts your keys with this computer's own key store. Each one goes only to the program of its model.`
  : html`Without the Studio app, each program reads its key from a variable in your terminal, and Studio keeps none.`

function ModelTable({ answer: { models, setup, problem, reload }, asked }: { answer: SetupAnswer; asked: string | null }) {
  const [open, setOpen] = useState(asked)
  useEffect(() => { if (asked) setOpen(asked) }, [asked])
  const suited = ({ suits }: ModelInfo) => (suits === null ? 'Not tested yet' : suits.length === STAGE_IDS.length ? 'Every step' : suits.length === 0 ? 'No step so far' : sentence(list(suits.flatMap((stage) => STAGES[stage].toLowerCase().split(' and ')))))
  // An address that leads to one model shouldn't open it again after the user closed it.
  const toggle = (id: string) => {
    if (asked) history.replaceState(null, '', setupLink())
    setOpen(open === id ? null : id)
  }
  return html`
    <section class="box table">
      ${models ? html`
        <table role="table">
          <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Model</th><th role="columnheader" scope="col">Your work goes to</th><th role="columnheader" scope="col">Access</th><th role="columnheader" scope="col">Good for</th></tr></thead>
          <tbody role="rowgroup">
            ${models.map((model) => html`
              <tr key=${model.id} role="row">
                <th role="rowheader" scope="row">${model.label}</th>
                <td role="cell" data-label="Your work goes to">${model.company ?? 'Nobody, it runs here'}</td>
                <td role="cell" data-label="Access">${model.problem ? html`<${Said} class="warn">${model.problem}<//>` : 'Ready'}
                  ${setup && html`<button type="button" class="quiet open-setup" aria-expanded=${open === model.id} aria-label=${`${open === model.id ? 'Close' : model.problem ? 'Set up' : 'Change'} ${model.label}`} onClick=${() => toggle(model.id)}>${open === model.id ? 'Close' : model.problem ? 'Set up' : 'Change'}</button>`}</td>
                <td role="cell" data-label="Good for">${suited(model)}${model.notes?.map((note) => html`<${Said} class="note">${note}<//>`)}</td>
              </tr>
              ${setup && open === model.id && html`<tr key=${`${model.id}-setup`} role="row" class="opened"><td role="cell" colspan="4"><${ModelSetupPanel} model=${model} setup=${setup} reload=${reload} /></td></tr>`}`)}
          </tbody>
        </table>` : html`<p class="muted" role="status">${problem ?? 'Looking for your models'}</p>`}
      <span class="muted">${ABOUT_KEYS}</span>
    </section>`
}

function Work({ settings, models, name, save, wrong, refuse }: Part & { name: string }) {
  const { attempts } = settings.limits
  const local = localId(models)
  const set = (stage: Stage, place: number, id: string) => {
    const now = settings.models[stage]
    const elsewhere = now.findIndex(({ model }) => model === id)
    const next = id === NOBODY ? now.slice(0, place) : now.with(place, choiceOf(id, settings, models))
    // One that has another place already changes places.
    save({ ...settings, models: { ...settings.models, [stage]: elsewhere < 0 ? next : next.with(elsewhere, now[place]!) } }, stage)
  }
  const add = (stage: Stage, id: string) => save({ ...settings, models: { ...settings.models, [stage]: [...settings.models[stage], choiceOf(id, settings, models)] } }, stage)
  return html`
    <section class="box work">
      <div><h2>Who does what in <${Said}>${name}<//></h2><span class="muted">If the first choice fails ${attempts === 1 ? 'once' : count(attempts, 'time')}, the next one takes over.</span></div>
      ${STAGE_IDS.map((stage) => {
        const choices = settings.models[stage]
        const left = models.filter(({ id }) => !choices.some(({ model }) => model === id))
        return html`
          <div key=${stage} class="stage" role="group" aria-label=${STAGES[stage]}>
            <strong>${STAGES[stage]}</strong>
            <div class="order">
              ${choices.length === 0 && html`
                <select key="first" aria-label=${`${STAGES[stage]}, choice 1`} value=${NOBODY} disabled=${settings.localOnly} onChange=${(event: TargetedEvent<HTMLSelectElement>) => add(stage, event.currentTarget.value)}>
                  <option value=${NOBODY} disabled>Choose a model</option>${models.map(({ id, label }) => html`<option value=${id}>${label}</option>`)}
                </select>`}
              ${choices.map(({ model }, place) => html`
                ${place > 0 && html`<span class="muted">then</span>`}
                <select key=${place} aria-label=${`${STAGES[stage]}, choice ${place + 1}`} value=${model} disabled=${settings.localOnly} onChange=${(event: TargetedEvent<HTMLSelectElement>) => set(stage, place, event.currentTarget.value)}>
                  ${models.map(({ id, label }) => html`<option value=${id}>${label}</option>`)}
                  ${!models.some(({ id }) => id === model) && html`<option value=${model}>${model}</option>`}
                  ${place > 0 && html`<option value=${NOBODY}>Ask me</option>`}
                </select>
                ${place > 0 && html`<span class="more">${place === choices.length - 1 && left.length > 0 && html`<button type="button" aria-label=${`${STAGES[stage]}: add another model`} title="Add another model" onClick=${() => add(stage, left[0]!.id)}><${Icon} name="plus" size=${18} /></button>`}</span>`}`)}
              ${choices.length === 1 && html`
                <span class="muted">then</span>
                <select key="next" aria-label=${`${STAGES[stage]}, choice 2`} value=${NOBODY} disabled=${settings.localOnly} onChange=${(event: TargetedEvent<HTMLSelectElement>) => add(stage, event.currentTarget.value)}>
                  <option value=${NOBODY}>Ask me</option>${left.map(({ id, label }) => html`<option value=${id}>${label}</option>`)}
                </select>
                <span class="more"></span>`}
            </div>
            <${NotKept} wrong=${wrong} at=${stage} />
          </div>`
      })}
      <${Names} settings=${settings} models=${models} local=${local} save=${save} wrong=${wrong} refuse=${refuse} />
    </section>`
}

/** What some models need besides being chosen: the name of a local one, or of the variable with a key. */
function Names({ settings, models, local, save, wrong, refuse }: Part & { local: string | null }) {
  const used = [...new Set(Object.values(settings.models).flat().map(({ model }) => model))]
  const names = localNames(settings, local)
  const usesLocal = local !== null && used.includes(local)
  // The app keeps keys itself, so there a variable is only for someone who uses one already.
  const cloud = used.filter((id) => id !== local && models.some((model) => model.id === id) && (!studioApp || choiceOf(id, settings, models).passEnv.length > 0))
  if (!usesLocal && (cloud.length === 0 || settings.localOnly)) return null
  return html`
    <div class="setup">
      ${usesLocal && html`<${TextField} label="Which local model" value=${names.length === 1 ? (names[0] ?? '') : ''} placeholder=${names.length > 1 ? 'Different for each step' : 'Such as qwen3:8b'}
        hint=${names.includes(null) ? 'Studio can\'t start a local model until you name one here.' : 'As Ollama or LM Studio calls it.'} warn=${names.includes(null)}
        save=${(name: string) => save(changeChoices(settings, (choice) => (choice.model === local ? { ...choice, localModel: name || null } : choice)), 'local')} wrong=${wrong} at="local" />`}
      ${!settings.localOnly && cloud.map((id) => {
        const choice = choiceOf(id, settings, models)
        return html`<${TextField} key=${id} label=${`Where ${modelName(id, models)} finds its key`} value=${choice.passEnv.join(' ')} placeholder="Nowhere, I signed in" wrong=${wrong} at=${id}
          refuse=${(text: string) => refuse(id, text)}
          hint="The name of a variable in your terminal. Never the key itself."
          save=${(text: string) => save(changeChoices(settings, (each) => (each.model === id ? { ...each, passEnv: text.split(/[\s,]+/).filter(Boolean) } : each)), id)} />`
      })}
    </div>`
}

/** With `refuse`, it takes only names of variables. */
function TextField({ label, value, placeholder, hint, warn = false, save, refuse, wrong, at }: {
  label: string; value: string; placeholder: string; hint: string; warn?: boolean; save(value: string): void; refuse?(why: string): void; wrong: Wrong | null; at: string
}) {
  const change = ({ currentTarget }: TargetedEvent<HTMLInputElement>) => {
    const text = currentTarget.value.trim()
    // What isn't the name of a variable may be the key itself, so it goes nowhere.
    if (!refuse || text === '' || /^[A-Z][A-Z0-9_]*([\s,]+[A-Z][A-Z0-9_]*)*$/.test(text)) return save(text)
    currentTarget.value = value
    refuse('That isn\'t the name of a variable, so it wasn\'t kept. Names look like DEEPSEEK_API_KEY.')
  }
  return html`
    <label class="field"><span>${label}</span><input type="text" maxlength="200" autocomplete="off" spellcheck=${false} placeholder=${placeholder} value=${value} onChange=${change} />
      ${wrong?.at === at ? html`<${NotKept} wrong=${wrong} at=${at} />` : html`<span class=${warn ? 'warn' : 'muted'}>${hint}</span>`}</label>`
}

function Reach({ settings, models, app, save, wrong, refuse }: Part & { app: PageApp | null }) {
  const seen = companies(settings, models)
  const before = (app?.sentTo ?? []).filter((company) => !seen.includes(company))
  const local = localId(models)
  const localOnly = async (on: boolean) => {
    // What the choices were before, for whoever changes their mind.
    const place = `studio-models:${app?.id ?? ''}`
    if (on) {
      write(place, settings.models)
      return save({ ...(local === null ? settings : onlyModel(settings, choiceOf(local, settings, models))), localOnly: true }, 'localOnly')
    }
    const earlier = read<Settings['models']>(place)
    const known = earlier && Object.values(earlier).flat().every(({ model }) => models.some(({ id }) => id === model))
    if (await save({ ...settings, localOnly: false, models: known ? earlier : settings.models }, 'localOnly')) write(place, null)
  }
  const limit = (at: keyof Settings['limits'], value: number | null) => save({ ...settings, limits: { ...settings.limits, [at]: value } }, at)
  return html`
    <section class="box reach">
      <div><h2>${app ? 'Who sees this app' : 'Who sees new apps'}</h2><span class="big">${seen.length > 0 ? list(seen) : 'Only this computer'}</span>
        ${seen.length === 0 && html`<span class="muted">Building still gets packages from npm. It sees which ones, and nothing of ${app ? 'this app' : 'your apps'}.</span>`}
        ${before.length > 0 && html`<span class="muted">Already received parts of it: <${Said}>${list(before)}<//></span>`}</div>
      <${Switch} name="Local only" checked=${settings.localOnly} change=${localOnly}>Never use a cloud model here, even if the local one fails. What was learned here then also goes only to local models.<//>
      <${NotKept} wrong=${wrong} at="localOnly" />
      <${Switch} name="Share lessons" checked=${settings.shareLessons} change=${(shareLessons: boolean) => save({ ...settings, shareLessons }, 'shareLessons')}>What Studio learns here helps your other apps. A lesson can carry a detail of this app to the companies that those apps use.<//>
      <${NotKept} wrong=${wrong} at="shareLessons" />
      <div class="limits">
        <${Limit} label="Stop at, dollars" value=${settings.limits.costUsd} change=${(costUsd: number | null) => limit('costUsd', costUsd)} refuse=${(text: string) => refuse('costUsd', text)} />
        <${Limit} label="Stop at, hours" value=${settings.limits.minutes === null ? null : Math.round(settings.limits.minutes / 0.6) / 100} change=${(hours: number | null) => limit('minutes', hours === null ? null : hours * 60)} refuse=${(text: string) => refuse('minutes', text)} />
        <${Limit} label="Tries per model" value=${settings.limits.attempts} whole change=${(attempts: number | null) => limit('attempts', attempts ?? 3)} refuse=${(text: string) => refuse('attempts', text)} />
      </div>
      ${(['costUsd', 'minutes', 'attempts'] as const).map((at) => html`<${NotKept} key=${at} wrong=${wrong} at=${at} />`)}
      ${app && app.minutes >= 1 && html`<span>So far: ${app.costUsd === null ? '' : `$${app.costUsd.toFixed(2)} and `}${duration(app.minutes)}</span>`}
      <span class="muted">Empty means no limit. Finished work is always kept. Some models don't report what they cost. Then a limit in dollars can't work, and Studio asks you once before it goes on.</span>
    </section>`
}

function Limit({ label, value, whole = false, change, refuse }: { label: string; value: number | null; whole?: boolean; change(value: number | null): void; refuse(why: string): void }) {
  const read = ({ currentTarget }: TargetedEvent<HTMLInputElement>) => {
    const number = currentTarget.valueAsNumber
    const empty = currentTarget.value === '' && !currentTarget.validity.badInput
    if (empty || (whole ? Number.isInteger(number) && number >= 1 && number <= TRIES : number > 0)) return change(empty ? null : number)
    currentTarget.value = String(value ?? '')
    refuse(`"${label}" stays as it was. ${whole ? `It takes a whole number from 1 to ${TRIES}.` : 'It takes a number above 0, or nothing for no limit.'}`)
  }
  return html`<label class="field"><span>${label}</span><input type="number" min=${whole ? 1 : 0} max=${whole ? TRIES : undefined} step=${whole ? 1 : 'any'} value=${value ?? ''} placeholder=${whole ? '' : 'No limit'} onChange=${read} /></label>`
}
