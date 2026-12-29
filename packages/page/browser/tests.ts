import { useState } from 'preact/hooks'
import { html } from './html.ts'
import { Icon, Said } from './pieces.ts'
import { notTested, provenRequirements, requirementResult, type ShownRequirement } from './results.ts'
import type { ModelInfo, PageApp, TaskEvidence } from './types.ts'
import { count, list, modelName } from './words.ts'

/** On the left when an app is finished: what was shown to work, and what wasn't. */
export function Outcome({ app }: { app: PageApp }) {
  const { brief, tasks } = app
  if (!brief) return null
  const all = brief.requirements.length
  const proven = provenRequirements(brief, tasks)
  return html`
    <h2 class="verdict">${proven === all ? (all === 1 ? 'The requirement works' : `All ${all} requirements work`) : `${proven} of ${all} requirements shown to work`}</h2>
    <p>I tested ${proven === 1 ? 'it' : proven === all ? 'each one' : 'those'} in a real browser. Pick one to see the proof.</p>
    <${Failed} app=${app} />
    <${NotTested} app=${app} />
    <p class="muted">Your project is in <code class="said" title=${app.folder}>${short(app.folder)}</code></p>`
}

/** Long enough for any usual place. Of others, the start and the end say enough. */
function short(folder: string): string {
  return folder.length <= 60 ? folder : `${folder.slice(0, 20)}…${folder.slice(-26)}`
}

function Failed({ app: { brief, tasks } }: { app: PageApp }) {
  const items = brief!.requirements.filter((each) => requirementResult(each, tasks).outcome === 'failed')
  if (items.length === 0) return null
  return html`
    <div class="card ask tight">
      <h2>${count(items.length, 'requirement')} didn't pass</h2>
      ${items.map(({ title }) => html`<${Said} as="p">${title}<//>`)}
      <span>Say below what you'd like to do about ${items.length === 1 ? 'it' : 'them'}.</span>
    </div>`
}

function NotTested({ app }: { app: PageApp }) {
  const items = app.brief ? notTested(app.brief, app.tasks) : []
  if (items.length === 0) return null
  return html`
    <div class="card ask tight">
      <h2>${count(items.length, 'thing')} I couldn't test</h2>
      ${items.map((text) => html`<${Said} as="p">${text}<//>`)}
      <span>Have a look at ${items.length === 1 ? 'it' : 'them'} yourself.</span>
    </div>`
}

const ICONS = { passed: 'tick', failed: 'cross', open: 'dot' } as const
const OUTCOMES = { 'passed': 'Passed', 'failed': 'Didn\'t pass', 'not-tested': 'Not tested', 'by-hand': 'For you to check', 'open': 'Not tested yet' }

export function TestsTab({ app, models }: { app: PageApp; models: ModelInfo[] | null }) {
  const [picked, setPicked] = useState<string | null>(null)
  if (!app.brief || !app.tasks.some(({ evidence }) => evidence)) {
    return html`<article class="paper nothing"><h2 class="display">No tests have run yet</h2><p class="lead">Each part of your website gets its own tests, written before the part itself. Their results and screenshots appear here as soon as the first part is done.</p></article>`
  }
  const requirements = app.brief.requirements.map((each) => requirementResult(each, app.tasks))
  const shown = requirements.find(({ id }) => id === picked) ?? requirements.find(({ evidence }) => evidence.length > 0) ?? requirements[0]!
  return html`
    <div class="picks" role="group" aria-label="Requirements">
      ${requirements.map(({ id, title, outcome }) => html`
        <button key=${id} type="button" class=${outcome} aria-pressed=${id === shown.id} title=${title} onClick=${() => setPicked(id)}>
          <${Icon} name=${ICONS[outcome]} size=${18} /><${Said}>${title}<//><span class="hidden">, ${{ passed: 'passed', failed: 'didn\'t pass', open: 'not shown to work yet' }[outcome]}</span>
        </button>`)}
    </div>
    <${Proof} key=${shown.id} app=${app} requirement=${shown} models=${models} />
    ${app.step !== 'done' && html`<p class="under"><span>Parts that aren't built yet have no results. When everything is built, you also see what I couldn't test.</span></p>`}`
}

function Proof({ app, requirement, models }: { app: PageApp; requirement: ShownRequirement; models: ModelInfo[] | null }) {
  const ids = new Set(requirement.criteria.map(({ id }) => id))
  const results = requirement.evidence.flatMap((evidence) => evidence.criteria.filter(({ id }) => ids.has(id)).map((result) => ({ ...result, task: evidence.task })))
  const address = (task: string, file: string) => ['/evidence', app.id, task, file].map((part, n) => (n === 0 ? part : encodeURIComponent(part))).join('/')
  const pictures = [...new Map(results.flatMap(({ task, screenshots }) => screenshots.map((each) => [`${task} ${each.file}`, { ...each, address: address(task, each.file) }] as const))).values()]
  const recordings = [...new Set(results.flatMap(({ task, recording }) => (recording ? [address(task, recording)] : [])))]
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
      ${first.length > 0 && html`<div class="pictures">${first.map(figure)}</div>`}
      ${others.length > 0 && html`<details><summary>${count(others.length, 'more screenshot')}</summary><div class="pictures">${others.map(figure)}</div></details>`}
      ${recordings.map((each) => html`<${Recording} key=${each} address=${each} />`)}
      <ul class="results">
        ${requirement.criteria.map(({ id, text, outcome, tests }) => html`
          <li key=${id} class=${outcome}><span><${Said}>${text}<//>${tests.some((name) => name !== text) && html`<${Said} class="muted">${count(tests.length, 'test')}: ${tests.join('; ')}<//>`}</span><strong>${OUTCOMES[outcome]}</strong></li>`)}
      </ul>
      ${requirement.evidence.length > 0 && html`<${BuiltBy} evidence=${requirement.evidence} models=${models} />`}
    </article>`
}

function Recording({ address }: { address: string }) {
  const [playing, setPlaying] = useState(false)
  if (playing) return html`<video class="recording" src=${address} controls autoplay aria-label="Recording of the test"></video>`
  return html`
    <button type="button" class="play" onClick=${() => setPlaying(true)}>
      <span class="round" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 18 18"><path d="M5.500 3 15 9 5.500 15z" fill="#ffffff" /></svg></span><span>Play the recording of this test</span>
    </button>`
}

function BuiltBy({ evidence, models }: { evidence: TaskEvidence[]; models: ModelInfo[] | null }) {
  const hints = [...new Set(evidence.flatMap((each) => each.hints))]
  return html`
    <div class="muted">
      ${evidence.map(({ task, title, builtBy, costUsd }) => html`
        <p key=${task}>"<${Said}>${title}<//>" was built by ${modelName(builtBy.model, models)}${builtBy.agentModel && html` (<${Said}>${builtBy.agentModel}<//>)`} on try ${builtBy.attempts}${costUsd !== null && `, for $${costUsd.toFixed(2)}`}.</p>`)}
      ${hints.length > 0 && html`<p>It was given ${hints.length === 1 ? 'this hint' : 'these hints'}: <${Said}>${list(hints)}<//>.</p>`}
    </div>`
}
