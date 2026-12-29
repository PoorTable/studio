import { useState } from 'preact/hooks'
import type { Act } from './app.ts'
import { html } from './html.ts'
import { Icon, Said } from './pieces.ts'
import { notTested, overall, requirementResult, type ShownRequirement } from './results.ts'
import type { ModelInfo, PageApp, TaskEvidence, TaskState } from './types.ts'
import { studioApp } from './window.ts'
import { CHANGED, count, ended, list, modelName, partsOf } from './words.ts'

/** On the left when an app is finished: what was shown to work, and what wasn't. */
export function Outcome({ app, act, busy }: { app: PageApp; act: Act; busy: boolean }) {
  const { brief, tasks } = app
  if (!brief) return null
  if (app.changed) return html`<${Changed} app=${app} act=${act} busy=${busy} />`
  const { all, passed, byHand, open, neverFailed, check } = overall(brief, tasks)
  const parts = partsOf(tasks)
  const some = `${passed} of ${all} requirements shown to work`
  const verdict = open === 0 && byHand === 0 && neverFailed.length > 0 ? 'Every test passed, but not all were seen failing' : passed < all ? some : all === 1 ? 'The requirement works' : `All ${all} requirements work`
  return html`
    <h2 class="verdict">${parts.done < parts.all ? ended(parts) : verdict}</h2>
    ${parts.done < parts.all && html`<p>${some}.</p>`}
    ${passed > 0 && html`<p>I tested ${passed === 1 ? 'it' : passed === all ? 'each one' : 'those'} in a real browser. Pick one to see the proof.</p>`}
    <${Unfinished} tasks=${tasks} />
    <${Failed} app=${app} />
    <${NotTested} app=${app} />
    ${neverFailed.length > 0 && html`
      <div class="card ask tight">
        <h2>Never seen failing</h2>
        ${neverFailed.map((text) => html`<${Said} as="p">${text}<//>`)}
        <span>${neverFailed.length === 1 ? 'Its test passes' : 'Their tests pass'}, but passed before anything was built for ${neverFailed.length === 1 ? 'it' : 'them'}. You said that ${neverFailed.length === 1 ? 'it works' : 'they work'} already, so try ${neverFailed.length === 1 ? 'it' : 'them'} yourself.</span>
      </div>`}
    ${check.length > 0 && html`
      <div class="card ask tight">
        <h2>Check by hand</h2>
        ${check.map((text) => html`<${Said} as="p">${text}<//>`)}
        <span>Only you can judge ${check.length === 1 ? 'this' : 'these'}.${byHand > 0 && ` ${byHand === 1 ? 'One requirement is' : `${byHand} requirements are`} open only because of that.`}</span>
      </div>`}
    <${Folder} app=${app} />`
}

function Folder({ app: { id, step, folder, changed } }: { app: PageApp }) {
  return html`
    <p class="muted">Your project is in <code class="said" title=${folder}>${short(folder)}</code></p>
    ${studioApp && html`
      <div class="buttons">
        ${step === 'done' && !changed && html`<button type="button" class="quiet" onClick=${() => studioApp!.openReport(id)}>Open the report</button>`}
        <button type="button" class="quiet" onClick=${() => studioApp!.showFolder(id)}>${/Mac/.test(navigator.platform) ? 'Show in Finder' : 'Show the folder'}</button>
      </div>`}`
}

/** Nothing is said about how well it works, because no check has seen it as it is now. */
function Changed({ app, act, busy }: { app: PageApp; act: Act; busy: boolean }) {
  return html`
    <h2 class="verdict">${CHANGED}</h2>
    <div class="card ask">
      <p>The files in your project aren't the ones that passed. Studio takes them over as they are now and runs every check again.</p>
      <div class="buttons"><button type="button" class="dark" aria-disabled=${busy} onClick=${() => busy || act({ do: 'check' })}>Check it now</button></div>
    </div>
    <${Folder} app=${app} />`
}

/** Long enough for any usual place. Of others, the start and the end say enough. */
function short(folder: string): string {
  return folder.length <= 60 ? folder : `${folder.slice(0, 20)}…${folder.slice(-26)}`
}

function Unfinished({ tasks }: { tasks: TaskState[] }) {
  const items = tasks.filter(({ status }) => status !== 'done')
  if (items.length === 0) return null
  return html`
    <div class="card ask tight">
      <h2>${count(items.length, 'part')} ${items.length === 1 ? 'isn\'t' : 'aren\'t'} finished</h2>
      ${items.map(({ title }) => html`<${Said} as="p">${title}<//>`)}
      <span>Say below what you'd like to do about ${items.length === 1 ? 'it' : 'them'}.</span>
    </div>`
}

function Failed({ app: { brief, tasks } }: { app: PageApp }) {
  const items = brief!.requirements.map((each) => requirementResult(each, tasks)).filter(({ outcome }) => outcome === 'failed')
  if (items.length === 0) return null
  return html`
    <div class="card ask tight">
      <h2>${count(items.length, 'requirement')} didn't pass</h2>
      ${items.map(({ title, criteria }) => html`<p><${Said}>${title}<//>${reasons(criteria.filter(({ outcome }) => outcome === 'failed'))}</p>`)}
      <span>Say below what you'd like to do about ${items.length === 1 ? 'it' : 'them'}.</span>
    </div>`
}

const reasons = (all: { why: string | null }[]) => html`<span class="why">${[...new Set(all.map(({ why }) => why))].join(' ')}</span>`

function NotTested({ app }: { app: PageApp }) {
  const items = app.brief ? notTested(app.brief, app.tasks) : []
  if (items.length === 0) return null
  return html`
    <div class="card ask tight">
      <h2>${count(items.length, 'thing')} I couldn't test</h2>
      ${items.map(({ text, why }) => html`<p><${Said}>${text}<//>${reasons([{ why }])}</p>`)}
      <span>Have a look at ${items.length === 1 ? 'it' : 'them'} yourself, or ask for a test below.</span>
    </div>`
}

const ICONS = { 'passed': 'tick', 'works-already': 'eye', 'failed': 'cross', 'not-tested': 'dot', 'by-hand': 'eye' } as const
const OUTCOMES = { 'passed': 'Passed', 'works-already': 'Never seen failing', 'failed': 'Didn\'t pass', 'not-tested': 'Not tested', 'by-hand': 'Check by hand' }

export function TestsTab({ app, models }: { app: PageApp; models: ModelInfo[] | null }) {
  const [picked, setPicked] = useState<string | null>(null)
  if (!app.brief || !app.tasks.some(({ evidence }) => evidence)) {
    return html`<article class="paper nothing"><h2 class="display">No tests have run yet</h2><p class="lead">Each part of your website gets its own tests, written before the part itself. Their results and screenshots appear here as soon as the first part is done.</p></article>`
  }
  const requirements = app.brief.requirements.map((each) => requirementResult(each, app.tasks))
  const shown = requirements.find(({ id }) => id === picked) ?? requirements.find(({ evidence }) => evidence.length > 0) ?? requirements[0]!
  return html`
    ${app.changed && html`<p class="warn">These results are for the version before the last change.</p>`}
    <div class="picks" role="group" aria-label="Requirements">
      ${requirements.map(({ id, title, outcome }) => html`
        <button key=${id} type="button" class=${outcome} aria-pressed=${id === shown.id} title=${title} onClick=${() => setPicked(id)}>
          <${Icon} name=${ICONS[outcome]} size=${18} /><${Said}>${title}<//><span class="hidden">, ${{ 'passed': 'passed', 'works-already': 'never seen failing', 'failed': 'didn\'t pass', 'not-tested': 'not shown to work yet', 'by-hand': 'check by hand' }[outcome]}</span>
        </button>`)}
    </div>
    <${Proof} key=${shown.id} app=${app} requirement=${shown} models=${models} />
    ${app.step !== 'done' && html`<p class="under"><span>Parts that aren't built yet have no results. When everything is built, you also see what I couldn't test.</span></p>`}`
}

function Proof({ app, requirement, models }: { app: PageApp; requirement: ShownRequirement; models: ModelInfo[] | null }) {
  const results = requirement.shown
  const tried = requirement.criteria.some((each) => each.tried)
  const address = (task: string, file: string) => ['/evidence', app.id, task, file].map((part, n) => (n === 0 ? part : encodeURIComponent(part))).join('/')
  const pictures = [...new Map(results.flatMap(({ task, screenshots }) => screenshots.map((each) => [`${task} ${each.file}`, { ...each, address: address(task, each.file) }] as const))).values()]
  const recordings = new Map(results.flatMap(({ task, recording, text }) => (recording ? [[address(task, recording), text] as const] : [])))
  const wide = pictures.filter(({ width }) => width >= 600)
  const narrow = pictures.filter(({ width }) => width < 600)
  const first = [...wide.slice(0, 1), ...narrow.slice(0, 1)]
  const others = [...wide.slice(1), ...narrow.slice(1)]
  const figure = (each: (typeof pictures)[number]) => html`
    <figure class=${each.width < 600 ? 'phone' : 'desktop'}>
      <a href=${each.address} target="_blank" rel="noopener"><img src=${each.address} alt=${`${each.label}, ${each.width} pixels wide`} loading="lazy" /></a>
      <figcaption>${each.width < 600 ? 'Phone' : 'Desktop'}</figcaption>
    </figure>`
  return html`
    <article class="paper proof">
      <div class="heading"><${Said} as="h2">${requirement.title}<//><span class="muted">${requirement.id} in your brief</span></div>
      ${requirement.why.length > 0 && tried && html`<p class="warn">Not shown to work yet. ${requirement.why.join(' ')}</p>`}
      ${first.length > 0 && html`<div class="pictures">${first.map(figure)}</div>`}
      ${others.length > 0 && html`<details><summary>${count(others.length, 'more screenshot')}</summary><div class="pictures">${others.map(figure)}</div></details>`}
      ${[...recordings].map(([each, text]) => html`<${Recording} key=${each} address=${each} text=${text} />`)}
      <ul class="results">
        ${requirement.criteria.map(({ id, text, outcome, why, tried, tests }) => html`
          <li key=${id} class=${outcome === 'not-tested' && !tried ? 'open' : outcome}><span><${Said}>${text}<//>${why && html`<span class="why">${why}</span>`}${tests.some((name) => name !== text) && html`<${Said} class="muted">${count(tests.length, 'test')}: ${tests.join('; ')}<//>`}</span><strong>${OUTCOMES[outcome]}</strong></li>`)}
      </ul>
      ${requirement.evidence.length > 0 && html`<${BuiltBy} evidence=${requirement.evidence} models=${models} />`}
    </article>`
}

function Recording({ address, text }: { address: string; text: string }) {
  const [playing, setPlaying] = useState(false)
  const caption = html`Recording: <${Said}>${text}<//>`
  if (playing) return html`<figure class="recorded"><video class="recording" src=${address} controls autoplay aria-label="Recording of the test"></video><figcaption>${caption}</figcaption></figure>`
  return html`
    <button type="button" class="play" onClick=${() => setPlaying(true)}>
      <span class="round" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 18 18"><path d="M5.500 3 15 9 5.500 15z" fill="#ffffff" /></svg></span><span><span class="hidden">Play. </span>${caption}</span>
    </button>`
}

function BuiltBy({ evidence, models }: { evidence: TaskEvidence[]; models: ModelInfo[] | null }) {
  const hints = [...new Set(evidence.flatMap((each) => each.hints))]
  return html`
    <div class="muted">
      ${evidence.map(({ task, title, builtBy, costUsd }) => html`
        <p key=${task}>"<${Said}>${title}<//>" ${builtBy.attempts === 0 ? html`worked already, so nothing was built for it${costUsd !== null && `. Its tests cost $${costUsd.toFixed(2)}`}` : html`was built by ${modelName(builtBy.model, models)}${builtBy.agentModel && html` (<${Said}>${builtBy.agentModel}<//>)`} on try ${builtBy.attempts}${costUsd !== null && `, for $${costUsd.toFixed(2)}`}`}.</p>`)}
      ${hints.length > 0 && html`<p>It was given ${hints.length === 1 ? 'this hint' : 'these hints'}: <${Said}>${list(hints)}<//>.</p>`}
    </div>`
}
