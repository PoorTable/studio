import { html } from './html.ts'
import { Doing, Said } from './pieces.ts'
import { NoSite, Site } from './site.ts'
import type { CheckName, ModelInfo, PageApp, TaskState } from './types.ts'
import { CHECKS, modelName } from './words.ts'

const BUSY = ['testing', 'building', 'checking']

export function PreviewTab({ app, models }: { app: PageApp; models: ModelInfo[] | null }) {
  const early = app.step !== 'building' && app.step !== 'done'
  const task = app.tasks.find(({ status }) => BUSY.includes(status)) ?? app.tasks.find(({ status }) => status === 'stuck')
  return html`
    ${app.preview
      ? html`<${Site} address=${app.preview} title=${`Preview of ${app.name}`} />`
      : html`<${NoSite} title="Nothing to show yet" text=${early ? 'Your website grows here once you\'ve approved the brief and the look.' : 'The website appears here as soon as the first part passes its checks.'} />`}
    ${task ? html`<${Checks} task=${task} app=${app} models=${models} />` : app.doing && app.running && !early && html`<section class="panel"><${Doing}>${app.doing}<//></section>`}`
}

function Checks({ task, app, models }: { task: TaskState; app: PageApp; models: ModelInfo[] | null }) {
  const { status, title, checks, attempt, model } = task
  const { attempts } = app.settings.limits
  const paused = !app.running
  const verb = paused && status !== 'stuck' ? 'Paused at' : { testing: 'Writing tests for', building: 'Now building', checking: 'Now checking', stuck: 'Stuck on', waiting: '', done: '' }[status]
  const failed = checks.filter(({ outcome }) => outcome === 'failed')
  // While it's being checked, the first one without a result is the one that runs. During a new try, results are from the last one.
  const running = status === 'checking' && failed.length === 0 ? (Object.keys(CHECKS) as CheckName[]).find((name) => !checks.some(({ check }) => check === name)) : null
  const stateOf = (name: CheckName): [string, string] => {
    const outcome = checks.find(({ check }) => check === name)?.outcome
    if (name === running) return paused ? ['running', 'Paused'] : ['running', 'Running']
    if (outcome === 'passed') return ['passed', 'Passed']
    if (outcome === 'failed') return ['failed', 'Didn\'t pass']
    return outcome === 'not-run' ? ['next', 'Not run'] : ['next', 'Next']
  }
  return html`
    <section class="panel">
      <div class="heading">
        <h2>${verb} "<${Said}>${title}<//>"</h2>
        <span class="muted">${model && `By ${modelName(model, models)}, `}${model ? 'try' : 'Try'} ${attempt}${attempt <= attempts && ` of ${attempts}`}</span>
      </div>
      <ul class="checks">
        ${(Object.keys(CHECKS) as CheckName[]).map((name) => {
          const [kind, label] = stateOf(name)
          return html`<li key=${name} class=${kind}><strong>${CHECKS[name]}</strong><span>${label}</span></li>`
        })}
      </ul>
      ${failed.map(({ check, failures }) => html`
        <div class="found">
          <p><strong>${status === 'stuck' ? 'The last try' : status === 'checking' ? 'This try' : 'The try before'} was rejected.</strong> "${CHECKS[check]}" found ${failures.length === 1 ? 'this' : failures.length === 0 ? 'a problem' : `${failures.length} problems`}:</p>
          <ul>${failures.slice(0, 5).map((failure) => html`<${Said} as="li">${failure}<//>`)}</ul>
          ${failures.length > 5 && html`<details><summary>Show the other ${failures.length - 5}</summary><ul>${failures.slice(5).map((failure) => html`<${Said} as="li">${failure}<//>`)}</ul></details>`}
        </div>`)}
    </section>`
}
