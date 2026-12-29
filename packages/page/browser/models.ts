import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { changeChoices, choiceOf, localId, localNames, onlyModel, STAGE_IDS } from './choices.ts'
import { tell, type Overview, useModels } from './connection.ts'
import { html } from './html.ts'
import { Heading, Icon, Said, Switch } from './pieces.ts'
import { modelsLink } from './route.ts'
import type { ModelInfo, PageApp, Settings, Stage } from './types.ts'
import { companies, count, duration, list, modelName, STAGES } from './words.ts'

const NOBODY = ''
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Models and settings: of one app, or of all new ones. */
export function ModelsScreen({ home, app }: { home: Overview; app: PageApp | null }) {
  const { value: models, problem: noModels } = useModels(null)
  const saved = app ? app.settings : home.defaults
  const [settings, setSettings] = useState(saved)
  const [status, setStatus] = useState<{ text: string; bad: boolean } | null>(null)
  // Several changes can follow each other quickly, and an older state may still arrive in between.
  const sending = useRef(0)
  useEffect(() => { if (sending.current === 0) setSettings(saved) }, [JSON.stringify(saved)])

  const save = async (next: Settings) => {
    setSettings(next)
    setStatus(null)
    sending.current += 1
    try {
      if (app) await tell('POST', `/api/apps/${encodeURIComponent(app.id)}/act`, { do: 'settings', settings: next })
      else await tell('PUT', '/api/defaults', next)
      setStatus({ text: 'Saved', bad: false })
    } catch (error) {
      setStatus({ text: `Not saved. ${(error as Error).message}`, bad: true })
    } finally {
      sending.current -= 1
    }
  }

  const name = app?.name ?? 'new apps'
  return html`
    <main id="work" class="models">
      <div class="heading wide">
        <${Heading} class="title">Models<//>
        <div class="row">
          <span role="status" class=${status?.bad ? 'warn' : 'muted'}>${status?.text}</span>
          <label for="which">Settings for</label>
          <select id="which" value=${app?.id ?? NOBODY} onChange=${(event: TargetedEvent<HTMLSelectElement>) => { location.hash = modelsLink(event.currentTarget.value || undefined) }}>
            ${home.apps.map((each) => html`<option value=${each.id}>${each.name}</option>`)}
            <option value=${NOBODY}>All new apps</option>
          </select>
        </div>
      </div>
      <${ModelTable} models=${models} problem=${noModels} />
      ${models && html`
        <div class="settings">
          <${Work} settings=${settings} models=${models} name=${name} save=${save} />
          <${Reach} settings=${settings} models=${models} app=${app} save=${save} />
        </div>`}
    </main>`
}

function ModelTable({ models, problem }: { models: ModelInfo[] | null; problem: string | null }) {
  const suited = ({ suits }: ModelInfo) => (suits === null ? 'Not tested yet' : suits.length === STAGE_IDS.length ? 'Every step' : suits.length === 0 ? 'No step so far' : sentence(list(suits.flatMap((stage) => STAGES[stage].toLowerCase().split(' and ')))))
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
                <td role="cell" data-label="Access">${model.problem ? html`<${Said} class="warn">${model.problem}<//>` : 'Ready'}</td>
                <td role="cell" data-label="Good for">${suited(model)}</td>
              </tr>`)}
          </tbody>
        </table>` : html`<p class="muted" role="status">${problem ?? 'Looking for your models'}</p>`}
      <span class="muted">You sign in to each agent yourself. Studio never asks for or stores your keys. Run <code>studio doctor</code> in your terminal to see what each model is good for.</span>
    </section>`
}

type Part = { settings: Settings; models: ModelInfo[]; save(settings: Settings): void }

function Work({ settings, models, name, save }: Part & { name: string }) {
  const { attempts } = settings.limits
  const local = localId(models)
  const set = (stage: Stage, place: number, id: string) => {
    const now = settings.models[stage]
    const elsewhere = now.findIndex(({ model }) => model === id)
    const next = id === NOBODY ? now.slice(0, place) : now.with(place, choiceOf(id, settings, models))
    // One that has another place already changes places.
    save({ ...settings, models: { ...settings.models, [stage]: elsewhere < 0 ? next : next.with(elsewhere, now[place]!) } })
  }
  const add = (stage: Stage, id: string) => save({ ...settings, models: { ...settings.models, [stage]: [...settings.models[stage], choiceOf(id, settings, models)] } })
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
          </div>`
      })}
      <${Setup} settings=${settings} models=${models} local=${local} save=${save} />
    </section>`
}

/** What some models need besides being chosen: the name of a local one, or of the variable with a key. */
function Setup({ settings, models, local, save }: Part & { local: string | null }) {
  const used = [...new Set(Object.values(settings.models).flat().map(({ model }) => model))]
  const names = localNames(settings, local)
  const usesLocal = local !== null && used.includes(local)
  const cloud = used.filter((id) => id !== local && models.some((model) => model.id === id))
  if (!usesLocal && (cloud.length === 0 || settings.localOnly)) return null
  return html`
    <div class="setup">
      ${usesLocal && html`<${TextField} label="Which local model" value=${names.length === 1 ? (names[0] ?? '') : ''} placeholder=${names.length > 1 ? 'Different for each step' : 'Such as qwen3:8b'}
        hint=${names.includes(null) ? 'Studio can\'t start a local model until you name one here.' : 'As Ollama or LM Studio calls it.'} warn=${names.includes(null)}
        save=${(name: string) => save(changeChoices(settings, (choice) => (choice.model === local ? { ...choice, localModel: name || null } : choice)))} />`}
      ${!settings.localOnly && cloud.map((id) => {
        const choice = choiceOf(id, settings, models)
        return html`<${TextField} key=${id} label=${`Where ${modelName(id, models)} finds its key`} value=${choice.passEnv.join(' ')} placeholder="Nowhere, I signed in" names
          hint="The name of a variable in your terminal. Never the key itself."
          save=${(text: string) => save(changeChoices(settings, (each) => (each.model === id ? { ...each, passEnv: text.split(/[\s,]+/).filter(Boolean) } : each)))} />`
      })}
    </div>`
}

function TextField({ label, value, placeholder, hint, warn = false, names = false, save }: {
  label: string; value: string; placeholder: string; hint: string; warn?: boolean; names?: boolean; save(value: string): void
}) {
  const [refused, setRefused] = useState(false)
  const change = ({ currentTarget }: TargetedEvent<HTMLInputElement>) => {
    const text = currentTarget.value.trim()
    // What isn't the name of a variable may be the key itself, so it goes nowhere.
    const bad = names && text !== '' && !/^[A-Z][A-Z0-9_]*([\s,]+[A-Z][A-Z0-9_]*)*$/.test(text)
    setRefused(bad)
    if (bad) currentTarget.value = value
    else save(text)
  }
  return html`
    <label class="field"><span>${label}</span><input type="text" maxlength="200" autocomplete="off" spellcheck=${false} placeholder=${placeholder} value=${value} onChange=${change} />
      <span class=${warn || refused ? 'warn' : 'muted'} role=${refused ? 'alert' : undefined}>${refused ? 'That isn\'t the name of a variable, so it wasn\'t kept. Names look like DEEPSEEK_API_KEY.' : hint}</span></label>`
}

function Reach({ settings, models, app, save }: Part & { app: PageApp | null }) {
  const seen = companies(settings, models)
  const before = (app?.sentTo ?? []).filter((company) => !seen.includes(company))
  const local = localId(models)
  // What the choices were before "Local only", for whoever changes their mind.
  const earlier = useRef<Settings['models'] | null>(null)
  const localOnly = (on: boolean) => {
    if (!on || local === null) return save({ ...settings, localOnly: on, models: earlier.current ?? settings.models })
    earlier.current = settings.models
    save({ ...onlyModel(settings, choiceOf(local, settings, models)), localOnly: true })
  }
  const limit = (changes: Partial<Settings['limits']>) => save({ ...settings, limits: { ...settings.limits, ...changes } })
  return html`
    <section class="box reach">
      <div><h2>${app ? 'Who sees this app' : 'Who sees new apps'}</h2><span class="big">${seen.length > 0 ? list(seen) : 'Only this computer'}</span>
        ${before.length > 0 && html`<span class="muted">Already received parts of it: <${Said}>${list(before)}<//></span>`}</div>
      <${Switch} name="Local only" checked=${settings.localOnly} change=${localOnly}>Never use a cloud model here, even if the local one fails. What was learned here then also goes only to local models.<//>
      <${Switch} name="Share lessons" checked=${settings.shareLessons} change=${(shareLessons: boolean) => save({ ...settings, shareLessons })}>What Studio learns here helps your other apps. A lesson can carry a detail of this app to the companies that those apps use.<//>
      <div class="limits">
        <${Limit} label="Stop at, dollars" value=${settings.limits.costUsd} change=${(costUsd: number | null) => limit({ costUsd })} />
        <${Limit} label="Stop at, hours" value=${settings.limits.minutes === null ? null : Math.round(settings.limits.minutes / 0.6) / 100} change=${(hours: number | null) => limit({ minutes: hours === null ? null : hours * 60 })} />
        <${Limit} label="Tries per model" value=${settings.limits.attempts} whole change=${(attempts: number | null) => limit({ attempts: attempts ?? 3 })} />
      </div>
      ${app && app.minutes >= 1 && html`<span>So far: ${app.costUsd === null ? '' : `$${app.costUsd.toFixed(2)} and `}${duration(app.minutes)}</span>`}
      <span class="muted">Empty means no limit. Finished work is always kept. Plans with a flat fee may report no cost.</span>
    </section>`
}

function Limit({ label, value, whole = false, change }: { label: string; value: number | null; whole?: boolean; change(value: number | null): void }) {
  const read = ({ currentTarget }: TargetedEvent<HTMLInputElement>) => {
    const number = currentTarget.valueAsNumber
    if (currentTarget.validity.badInput || number <= 0 || (whole && !(Number.isInteger(number) && number <= 20))) currentTarget.value = String(value ?? '')
    else change(Number.isNaN(number) ? null : number)
  }
  return html`<label class="field"><span>${label}</span><input type="number" min=${whole ? 1 : 0} max=${whole ? 20 : undefined} step=${whole ? 1 : 'any'} value=${value ?? ''} placeholder=${whole ? '' : 'No limit'} onChange=${read} /></label>`
}
