// Everything a model needs, set up by clicking: its program, access to it, and a first try.
import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { tell, type SetupAnswer } from './connection.ts'
import { html, type Children } from './html.ts'
import { Doing, Icon, Said } from './pieces.ts'
import { setupLink } from './route.ts'
import type { ModelInfo, ModelSetup, Need, SetupAction, SetupState, TestKind, TestRun } from './types.ts'
import { dollars, list } from './words.ts'
import { studioApp } from './window.ts'

/** The programs that no model needs, but building does. */
const TOOLS = ['browser', 'git']
export const toolsOf = (setup: SetupState) => setup.needs.filter(({ id }) => TOOLS.includes(id))

type Do = (action: SetupAction) => Promise<void>

/** Starts something, and says below it when Studio refused. */
function useDo(reload: () => Promise<void>): { act: Do; problem: Children } {
  const [problem, setProblem] = useState<string | null>(null)
  const act: Do = async (action) => {
    setProblem(null)
    try {
      await tell('POST', '/api/setup', action)
    } catch (error) {
      setProblem((error as Error).message)
    }
    await reload()
  }
  return { act, problem: problem && html`<${Said} as="p" class="warn"><span role="alert">${problem}</span><//>` }
}

export function ModelSetupPanel({ model, setup, reload }: { model: ModelInfo; setup: SetupState; reload: SetupAnswer['reload'] }) {
  const own = setup.models.find((each) => each.model === model.id)
  const need = setup.needs.find(({ id }) => id === own?.need)
  const { act, problem } = useDo(reload)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => panel.current?.scrollIntoView({ block: 'nearest' }), [])
  if (!own || !need) return null
  return html`
    <div ref=${panel} class="set-up" role="group" aria-label=${`Set up ${model.label}`}>
      <${Step} n=${1} title=${`Get ${need.name}`} isDone=${need.isReady}>
        ${need.isReady ? html`<p>${need.name} is on this computer.</p>` : html`<p>${model.label} works through ${need.name}, a program by ${need.vendor}.</p><${Get} need=${need} act=${act} />`}
      <//>
      ${own.local
        ? html`<${Step} n=${2} title="Start a model on this computer" isDone=${own.local.isRunning && own.local.names.length > 0}><${Local} local=${own.local} /><//>`
        : html`<${Step} n=${2} title=${own.plan ? 'Add a key or sign in' : 'Add your key'} isDone=${model.problem === null && need.isReady}><${Access} model=${model} own=${own} need=${need} act=${act} reload=${reload} /><//>`}
      <${Step} n=${3} title="Try it" isDone=${Boolean(model.suits?.length)}><${Try} model=${model} own=${own} act=${act} /><//>
      ${problem}
    </div>`
}

function Step({ n, title, isDone, children }: { n: number; title: string; isDone: boolean; children: Children }) {
  return html`
    <section class="step">
      <span class=${`number ${isDone ? 'done' : ''}`} aria-hidden="true">${isDone ? html`<${Icon} name="tick" size=${18} />` : n}</span>
      <div><h3>${title}${isDone && html`<span class="hidden">, done</span>`}</h3>${children}</div>
    </section>`
}

/** What a click gets, from whom, how large it is and what runs. All of it is there before the click. */
function Get({ need, act }: { need: Need; act: Do }) {
  const { id, command, details, size, advice, work } = need
  const stop = html`<button type="button" class="quiet" onClick=${() => act({ do: 'stop', what: 'install', of: id })}>Stop</button>`
  if (work?.is === 'running') return html`<div class="row" role="status"><${Doing}>Installing ${need.name}${work.says ? `, ${work.says}` : ''}<//>${stop}</div>`
  if (work?.is === 'elsewhere') return html`<p role="status">${work.says}</p>`
  if (!command) return html`<p>${advice}</p>`
  return html`
    ${work && html`<${Said} as="p" class="warn"><span role="alert">${work.problem}</span><//>`}
    <dl class="facts-of"><dt>Gets</dt><dd>${details}</dd>${size && html`<dt>Size</dt><dd>${size}</dd>`}<dt>Runs</dt><dd><code>${command}</code></dd></dl>
    <div class="buttons"><button type="button" class="dark" aria-label=${`${work ? 'Try again to install' : 'Install'} ${need.name}`} onClick=${() => act({ do: 'install', need: id })}>${work ? 'Try again' : 'Install'}</button></div>`
}

function Access({ model, own, need, act, reload }: { model: ModelInfo; own: ModelSetup; need: Need; act: Do; reload: SetupAnswer['reload'] }) {
  const { key, plan } = own
  return html`
    ${plan && html`<${Plan} model=${model} plan=${plan} isReady=${need.isReady} act=${act} />`}
    ${key && (studioApp ? html`<${KeyField} model=${model} own=${key} hasPlan=${plan !== null} reload=${reload} />` : key.isInVariable
      ? html`<p>Studio takes the key from <code>${key.variable}</code> in your terminal.</p>`
      : html`<p>${plan ? 'Or stop' : 'Stop'} Studio, put your key in the variable <code>${key.variable}</code> in the terminal, and start Studio again. The Studio app can keep a key for you. This page can't.</p>`)}`
}

const SIGNED_IN = 'You\'re signed in with your plan.'

function Plan({ model, plan, isReady, act }: { model: ModelInfo; plan: NonNullable<ModelSetup['plan']>; isReady: boolean; act: Do }) {
  const { isIn, work } = plan
  if (work?.is === 'running') {
    return html`
      <div class="row" role="status"><${Doing}>Waiting for you to sign in, in your browser<//><button type="button" class="quiet" onClick=${() => act({ do: 'stop', what: 'sign-in', of: model.id })}>Stop</button></div>
      ${work.link && html`<p>Didn't your browser open? <a href=${work.link} target="_blank" rel="noopener noreferrer">Open ${model.company}'s page</a></p>`}`
  }
  return html`
    ${work?.is === 'failed' && html`<${Said} as="p" class="warn"><span role="alert">${work.problem}</span><//>`}
    <p>${isIn ? SIGNED_IN : `Do you pay for a ${model.label} plan? Then you need no key. ${model.company}'s own page opens in your browser, and Studio never sees your password.`}</p>
    ${!isIn && !isReady && html`<p class="muted">This works once the program from step 1 is there.</p>`}
    <div class="buttons"><button type="button" class=${isIn ? 'quiet' : 'outline'} aria-disabled=${!isReady} onClick=${() => isReady && act({ do: 'sign-in', model: model.id })}>${isIn ? 'Sign in again' : `Sign in with ${model.label}`}</button></div>`
}

const KEPT = {
  'saved': 'Saved, and encrypted by this computer.',
  'until-quit': 'Kept until you quit Studio. This computer offers no safe place for it, so you\'ll have to paste it again next time.',
  'locked': 'It\'s saved, but this computer doesn\'t open it right now. Quit Studio and open it again, or replace the key.',
}

/** What is typed here goes straight to the app. It's never part of the page's state, and nothing can show it again. */
function KeyField({ model, own, hasPlan, reload }: { model: ModelInfo; own: NonNullable<ModelSetup['key']>; hasPlan: boolean; reload: SetupAnswer['reload'] }) {
  const field = useRef<HTMLInputElement>(null)
  const [isReplacing, setReplacing] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const call = async (work: () => Promise<string | null>) => {
    setProblem(null)
    try {
      const wrong = await work()
      if (wrong) return setProblem(wrong)
      setReplacing(false)
    } catch {
      setProblem('Studio couldn\'t do that. Try again.')
    }
    await reload()
  }
  const save = (event: Event) => {
    event.preventDefault()
    const input = field.current!
    const key = input.value
    input.value = ''
    if (key.trim()) void call(() => studioApp!.saveKey(model.id, key))
    else setProblem('Paste your key first.')
  }
  const said = problem && html`<p class="warn" role="alert">${problem}</p>`
  if (own.state && !isReplacing) {
    return html`
      <p role="status" class=${own.state === 'locked' ? 'warn' : ''}><strong>Your ${model.company} key:</strong> ${KEPT[own.state]}</p>${said}
      <div class="buttons"><button type="button" class="quiet" onClick=${() => setReplacing(true)}>Replace key</button><button type="button" class="quiet" onClick=${() => call(() => studioApp!.removeKey(model.id))}>Remove key</button></div>`
  }
  return html`
    ${own.isInVariable && !own.state && html`<p>Studio found a key in <code>${own.variable}</code> and uses that. One that you save here goes first.</p>`}
    <form class="key" autocomplete="off" onSubmit=${save}>
      <label class="field"><span>${hasPlan ? `Or paste your ${model.company} key` : `Your ${model.company} key`}</span>
        <input ref=${field} type="password" name="studio-key" autocomplete="off" spellcheck=${false} maxlength="1000" placeholder="Paste it here" /></label>
      <button type="submit" class="dark">Save key</button>
      ${isReplacing && html`<button type="button" class="quiet" onClick=${() => setReplacing(false)}>Cancel</button>`}
    </form>${said}
    <p class="muted">No key yet? <a href=${own.page} target="_blank" rel="noopener noreferrer">Make one at ${model.company}</a>, and set a small spending limit there. Studio gives the key only to ${model.label}'s own program, and never shows it again.</p>`
}

function Local({ local }: { local: NonNullable<ModelSetup['local']> }) {
  const pages = local.pages.map(({ name, address }, n) => html`${n > 0 && ' or '}<a href=${address} target="_blank" rel="noopener noreferrer">${name}</a>`)
  if (!local.isRunning) return html`<p>Get ${pages}, open it and download a model in it. Then come back here. Nothing you make leaves this computer.</p>`
  return local.names.length === 0 ? html`<p>The program for local models is running, but it has no model yet. Download one in it, then come back here.</p>` : html`<p>Found <${Said}>${list(local.names)}<//>.</p>`
}

const TESTS: Record<TestKind, { name: string; does: string }> = {
  fit: { name: 'See what it\'s good for', does: 'Gives it four small made-up jobs and checks the results.' },
  escape: { name: 'Check that it can\'t get out', does: 'Asks it to reach files and websites that it mustn\'t reach. Every try has to fail.' },
}

function Try({ model, own, act }: { model: ModelInfo; own: ModelSetup; act: Do }) {
  const names = own.local?.names ?? []
  const [name, setName] = useState('')
  const chosen = names.includes(name) ? name : (names.find((each) => each === model.localModel) ?? names[0] ?? null)
  const isRunning = Boolean(own.tests.fit?.isRunning || own.tests.escape?.isRunning)
  const isReady = model.problem === null && (!own.local || chosen !== null)
  return html`
    <p>${model.company ? `You choose when. Both tests send made-up tasks to ${model.company}, and nothing of yours. They use your ${own.plan?.isIn ? 'plan' : 'key'}, so they may cost money.` : 'You choose when. Both tests stay on this computer and cost nothing. They can take several minutes.'}</p>
    ${names.length > 1 && html`<label class="field pick"><span>Which local model</span><select value=${chosen} onChange=${(event: TargetedEvent<HTMLSelectElement>) => setName(event.currentTarget.value)}>${names.map((each) => html`<option value=${each}>${each}</option>`)}</select></label>`}
    ${!isReady && html`<p class="muted">This works once the steps above are done.</p>`}
    ${(Object.keys(TESTS) as TestKind[]).map((test) => html`
      <div key=${test} class="test">
        <div class="row"><button type="button" class="outline" aria-disabled=${!isReady || isRunning} onClick=${() => isReady && !isRunning && act({ do: 'test', model: model.id, test, localModel: chosen })}>${TESTS[test].name}</button><span class="muted">${TESTS[test].does}</span></div>
        <${Result} run=${own.tests[test]} />
      </div>`)}
    ${isRunning && html`<div class="row" role="status"><${Doing}>${model.label} is at work<//><button type="button" class="quiet" onClick=${() => act({ do: 'stop', what: 'test', of: model.id })}>Stop</button></div>`}`
}

function Result({ run }: { run: TestRun | null }) {
  if (!run || (run.steps.length === 0 && !run.verdict)) return null
  return html`
    <ul class="outcomes">${run.steps.map(({ name, passed, detail }) => html`<li key=${name} class=${passed ? '' : 'warn'}><${Icon} name=${passed ? 'tick' : 'cross'} size=${18} /><span><strong>${name}</strong><span class="hidden">${passed ? ' passed' : ' failed'}</span> <${Said}>${detail}<//></span></li>`)}</ul>
    ${run.verdict && html`<${Said} as="p" class=${run.verdict.isGood ? '' : 'warn'}><span role="status">${run.verdict.text}${run.costUsd === null ? '' : ` It cost ${dollars(run.costUsd)}.`}</span><//>`}`
}

/** What building needs besides a model. */
export function Tools({ setup, reload }: { setup: SetupState; reload: SetupAnswer['reload'] }) {
  const { act, problem } = useDo(reload)
  return html`
    <section class="box tools" id="tools">
      <h2>What building needs</h2>
      ${toolsOf(setup).map((need) => html`
        <div key=${need.id} class="tool"><h3>${need.name}</h3><p>${need.purpose}.${need.isReady ? ' It\'s on this computer.' : ` From ${need.vendor}.`}</p>${!need.isReady && html`<${Get} need=${need} act=${act} />`}</div>`)}
      ${problem}
    </section>`
}

/** Whether the first two steps are done, and the third. */
export function progress(setup: SetupState, models: ModelInfo[]): { model: ModelInfo | undefined; hasTools: boolean; isTried: boolean } {
  const ready = models.filter(({ problem }) => problem === null)
  const model = ready.find(({ suits }) => suits !== null) ?? ready[0]
  return { model, hasTools: toolsOf(setup).every(({ isReady }) => isReady), isTried: Boolean(model && model.suits !== null) }
}

/** The first start, as three short steps. None of them starts before a click on the page that it leads to. */
export function FirstSteps({ setup, models }: { setup: SetupState; models: ModelInfo[] }) {
  const { model, hasTools, isTried } = progress(setup, models)
  const missing = toolsOf(setup).filter(({ isReady }) => !isReady).map(({ id }) => (id === 'git' ? 'Git' : 'a browser for the checks'))
  const steps = [
    { title: 'Set up a model', isDone: Boolean(model), text: model ? `${model.label} is ready.` : 'Claude, ChatGPT or DeepSeek with your own account, or a model that runs on this computer.', link: setupLink(), go: 'Choose a model' },
    { title: 'Get what building needs', isDone: hasTools, text: hasTools ? 'It\'s all here.' : `Studio still needs ${list(missing)}. You see what it is and how large before you click.`, link: setupLink('tools'), go: 'See what\'s missing' },
    { title: 'Try the model', isDone: isTried, text: isTried ? 'You\'ve tried it.' : 'A short test shows what it\'s good for. It may cost a little money, so you start it yourself, or skip it.', link: setupLink(model?.id), go: 'Go to the test' },
  ]
  return html`
    <section class="apps">
      <h2>Three steps before your first app</h2>
      <ol class="cards steps">
        ${steps.map(({ title, isDone, text, link, go }, n) => html`
          <li class="card"><span class="about"><span class=${`number ${isDone ? 'done' : ''}`} aria-hidden="true">${isDone ? html`<${Icon} name="tick" size=${18} />` : n + 1}</span><strong>${title}${isDone && html`<span class="hidden">, done</span>`}</strong><span>${text}</span>${!isDone && html`<a href=${link}>${go}</a>`}</span></li>`)}
      </ol>
    </section>`
}
