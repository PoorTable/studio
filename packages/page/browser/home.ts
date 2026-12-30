import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Picture } from './art.ts'
import { choiceOf, changeChoices, isChosen, localId, localNames, onlyModel, theModel, whereItGoes } from './choices.ts'
import { tell, type Overview, type SetupAnswer, useSetup } from './connection.ts'
import { html } from './html.ts'
import { Heading, Icon, Said, sendOnEnter } from './pieces.ts'
import { appLink, setupLink } from './route.ts'
import { FirstSteps, progress } from './setup.ts'
import type { Card } from './types.ts'
import { need, standing, toCheck } from './words.ts'

const MIXED = 'as-set'
let draft = ''

export function Home({ home, fresh }: { home: Overview; fresh: boolean }) {
  const answer = useSetup()
  const { setup, models } = answer
  const now = setup && models && progress(setup, models)
  const mustSetUp = now && !(now.model && now.hasTools)
  return html`
    <main id="work" class="home">
      <${NewApp} home=${home} fresh=${fresh} answer=${answer} />
      ${home.apps.length === 0 && now && !(now.model && now.hasTools && now.isTried) && html`<${FirstSteps} setup=${setup} models=${models} />`}
      ${home.apps.length > 0 ? html`<${Apps} apps=${home.apps} />` : !mustSetUp && html`<${FirstTime} />`}
    </main>`
}

function NewApp({ home, fresh, answer }: { home: Overview; fresh: boolean; answer: SetupAnswer }) {
  const { setup, models, problem: noModels } = answer
  const [idea, setIdea] = useState(draft)
  const [picked, setPicked] = useState<string | null>(null)
  const [localOnly, setLocalOnly] = useState(home.defaults.localOnly)
  const [localName, setLocalName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (fresh) box.current?.focus() }, [fresh])

  const local = localId(models ?? [])
  const usual = theModel(home.defaults) ?? MIXED
  const model = localOnly && local ? local : (picked ?? usual)
  const name = localName ?? localNames(home.defaults, local).find(Boolean) ?? ''
  const usesLocal = model !== null && model === local
  const settings = {
    ...changeChoices(
      model === MIXED ? home.defaults : onlyModel(home.defaults, choiceOf(model, home.defaults, models ?? [])),
      (choice) => (choice.model === local && usesLocal ? { ...choice, localModel: name.trim() || null } : choice),
    ),
    localOnly,
  }
  const missing = models?.find(({ id }) => id === model)?.problem

  const start = async () => {
    if (busy) return
    const missesModel = !isChosen(settings) ? 'Choose a model first.' : usesLocal && !name.trim() ? 'Say which local model to use.' : null
    setProblem(!idea.trim() ? 'Describe your idea first. One sentence is enough.' : missesModel)
    if (!idea.trim()) return box.current?.focus()
    if (missesModel) return
    setBusy(true)
    try {
      const { id } = await tell<{ id: string }>('POST', '/api/apps', { idea: idea.trim(), settings })
      draft = ''
      location.hash = appLink(id)
    } catch (error) {
      setProblem((error as Error).message)
      setBusy(false)
    }
  }

  return html`
    <section class="start">
      <${Heading} class="title" focus=${!fresh}>What do you want to build?<//>
      <form class="idea" onSubmit=${(event: Event) => { event.preventDefault(); void start() }}>
        <label class="hidden" for="idea">Your idea</label>
        <textarea id="idea" ref=${box} rows="3" maxlength="20000" placeholder="A habit tracker for couples, so we can see each other’s week at a glance" value=${idea}
          onInput=${(event: TargetedEvent<HTMLTextAreaElement>) => setIdea(draft = event.currentTarget.value)} onKeyDown=${sendOnEnter(() => void start())} />
        <div class="row">
          <select aria-label="Model" value=${model} disabled=${localOnly || !models} onChange=${(event: TargetedEvent<HTMLSelectElement>) => { setPicked(event.currentTarget.value); setProblem(null) }}>
            ${usual === MIXED && html`<option value=${MIXED}>${isChosen(home.defaults) ? 'Several models' : 'Choose a model'}</option>`}
            ${models ? models.map(({ id, label }) => html`<option value=${id}>${label}</option>`) : usual !== MIXED && html`<option value=${usual}>${usual}</option>`}
          </select>
          <button type="button" class="lock" aria-pressed=${localOnly} onClick=${() => { setLocalOnly(!localOnly); setProblem(null) }}><${Icon} name="lock" /><span>Local only</span></button>
          ${usesLocal && html`<input class="local-name" aria-label="Which local model" placeholder="Such as qwen3:8b" maxlength="200" value=${name}
            onInput=${(event: TargetedEvent<HTMLInputElement>) => setLocalName(event.currentTarget.value)} />`}
          <button type="submit" class="round large" aria-label="Start building" aria-disabled=${busy}><${Icon} name="up" size=${22} /></button>
        </div>
      </form>
      <div class="where">
        <span role="status">${models ? whereItGoes(settings, models) : (noModels ?? 'Looking for your models')}</span>
        ${missing && html`<${Said} as="span" class="warn">${missing}${setup && html` <a href=${setupLink(model)}>Set it up</a>`}<//>`}
        ${problem && html`<${Said} as="span" class="warn"><span role="alert">${problem}</span><//>`}
      </div>
    </section>`
}

function Apps({ apps }: { apps: Card[] }) {
  return html`
    <section class="apps">
      <h2>Your apps</h2>
      <ul class="cards">
        ${apps.map((app) => html`
          <li key=${app.id}><a class="card" href=${appLink(app.id)}>
            <${Picture} app=${app} />
            <span class="about"><strong class="said">${app.name}</strong><span>${standing(app)}</span>${need(app) && html`<span class="need">${need(app)}</span>`}${toCheck(app) && html`<${Said}>${toCheck(app)}<//>`}</span>
          </a></li>`)}
      </ul>
    </section>`
}

const STEPS = [
  ['A few questions', 'I ask only about what your idea leaves open. You can always say "You decide".'],
  ['Your yes, twice', 'You approve a one-page brief, then how it looks. Nothing gets built before that.'],
  ['Built and tested', 'You watch the website grow. Each part comes with proof that it works.'],
]

function FirstTime() {
  return html`
    <section class="apps">
      <h2>What happens next</h2>
      <ol class="cards steps">
        ${STEPS.map(([title, text], n) => html`<li class="card"><span class="about"><span class="number" aria-hidden="true">${n + 1}</span><strong>${title}</strong><span>${text}</span></span></li>`)}
      </ol>
    </section>`
}
