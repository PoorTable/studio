import { createHash } from 'node:crypto'
import { CHECKS, WIDTHS, type CheckName } from '@studio/project'
import { worst, type Criterion, type Gap, type Proof, type Report, type Requirement, type Status, type Task } from './gather.ts'
import { address, html, Markup, type Part } from './html.ts'
import { STYLE } from './style.ts'

const LABELS: Record<Status, string> = { passed: 'Passed', 'works-already': 'Never seen failing', 'by-hand': 'By hand', failed: 'Failed', 'not-tested': 'Not tested', missing: 'Proof missing' }
const chip = (status: Status) => html`<span class="status ${status}">${LABELS[status]}</span>`
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const commitOf = (task: Task) => (task.saved?.commit ? html`<code>${task.saved.commit.slice(0, 12)}</code>` : 'none')

// `file:` is named because not every browser counts a file next to the page as 'self'.
const POLICY = `default-src 'none'; img-src 'self' file:; media-src 'self' file:; style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'; base-uri 'none'; form-action 'none'`

function page(title: string, header: Part, main: Part): string {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${new Markup(POLICY)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${new Markup(STYLE)}</style>
</head>
<body>
<header>${header}</header>
<main>${main}</main>
<footer><p>Written by Studio from the files in studio/. This page needs neither Studio nor a connection.</p></footer>
</body>
</html>
`.source
}

/** Which state of the project the pages speak of. Said on every one of them. */
function proofFor({ commit, changed }: Report): Part {
  if (!commit) return html`<p class="quiet">No commit holds a proof yet.</p>`
  return html`<p class="quiet">The proof is for commit <code>${commit.slice(0, 12)}</code>.${changed?.length ? html` <strong>The project's files have changed since then, so this is for an earlier state.</strong>` : ''}</p>`
}

function verdict(report: Report): Part {
  const all = report.requirements
  const of = (status: Status) => all.filter((each) => each.status === status).length
  const counts = [
    of('failed') && `${count(of('failed'), 'requirement')} failed`,
    of('not-tested') && `${count(of('not-tested'), 'requirement')} not tested`,
    of('missing') && `${count(of('missing'), 'requirement')} with proof missing`,
    of('by-hand') && `${count(of('by-hand'), 'requirement')} to judge by hand`,
    of('works-already') && `${count(of('works-already'), 'requirement')} never seen failing`,
    of('passed') && `${count(of('passed'), 'requirement')} passed`,
  ].filter(Boolean)
  const headline = report.status === 'by-hand' ? 'Everything a machine can test passed. The rest is for you to judge'
    : report.status === 'works-already' ? 'Every test passed, but not all of them were ever seen failing'
    : report.status !== 'passed' ? 'Not everything is proven'
    : all.length === 1 ? 'The one requirement was tested and passed' : `All ${all.length} requirements were tested and passed`
  return html`<section class="verdict ${report.status}">
<h2>${headline}</h2>
${proofFor(report)}
<p>${report.status === 'passed' ? 'Each was tried in a real browser, at phone and desktop width.' : `${counts.join(', ') || 'No requirement could be read'}.`}</p>
</section>`
}

const SECTIONS = [['failed', 'Failed'], ['not-tested', 'Not tested'], ['missing', 'Proof missing'], ['works-already', 'Never seen failing'], ['by-hand', 'By hand']] as const

function gapList(gaps: Gap[], tasks: Task[]): Part {
  const link = (id: string | null) => tasks.some((task) => task.id === id && task.page) && html` <a href="./${id}/index.html">See ${id}</a>`
  return SECTIONS.map(([status, title]) => {
    const own = gaps.filter((each) => each.status === status)
    return own.length > 0 && html`<section class="gaps ${status}">
<h2>${title}</h2>
<ul>${own.map((each) => html`<li><strong>${each.subject}</strong> ${each.words && html`<span>${each.words}</span> `}<span class="quiet">${each.why}</span>${link(each.task)}</li>`)}</ul>
</section>`
  })
}

const builtBy = (task: Task) => task.evidence
  ? html`${task.evidence.builtBy.attempts > 0 ? `Built by ${task.evidence.builtBy.model} in ${count(task.evidence.builtBy.attempts, 'attempt')}` : 'Nothing had to be built'}, commit ${commitOf(task)}.`
  : html`${task.problem}`

function requirementCard(requirement: Requirement, { tasks, gaps }: Report): Part {
  // What a criterion doesn't say itself, such as a failed check or a lost screenshot.
  // What no criterion says itself, such as a missing screenshot.
  const more = gaps.filter((each) => each.subject === requirement.id)
  const own = tasks.filter((task) => requirement.criteria.some((each) => each.tasks.includes(task.id)))
  return html`<article id="${requirement.id}">
<div class="title"><h3>${requirement.id} ${requirement.title}</h3>${chip(requirement.status)}</div>
<p class="words">${requirement.text || "The brief can't be read, so the words are missing."}</p>
<ul>${requirement.criteria.map((each) => html`<li>${each.id} ${each.text} ${chip(each.status)}${each.why.map((why) => html` <span class="quiet">${why}</span>`)}</li>`)}</ul>
${more.map((each) => html`<p><strong>${each.subject}</strong> ${each.why}</p>`)}
${own.map((task) => html`<p class="quiet">${task.page ? html`<a href="./${task.id}/index.html">${task.id} ${task.title}</a>` : html`${task.id} ${task.title}`}: ${builtBy(task)}</p>`)}
</article>`
}

export function indexPage(report: Report): string {
  return page(
    `${report.name}: test evidence`,
    html`<p class="quiet">Test evidence</p><h1>${report.name}</h1><p>${report.summary}</p>`,
    html`${verdict(report)}
${gapList(report.gaps, report.tasks)}
${report.requirements.length > 0 && html`<h2>Requirements</h2>`}
${report.requirements.map((each) => requirementCard(each, report))}
${report.tasks.length > 0 && html`<section class="card"><h2>Tasks</h2>
<ul>${report.tasks.map((task) => html`<li>${task.page ? html`<a href="./${task.id}/index.html">${task.id} ${task.title}</a>` : html`${task.id} ${task.title}`}</li>`)}</ul>
</section>`}`,
  )
}

const widthName = (width: number) => (width === WIDTHS[0] ? `Phone, ${width} px` : width === WIDTHS[1] ? `Desktop, ${width} px` : `${width} px`)

function shots(proofs: Proof[]): Part {
  const all = proofs.flatMap((each) => each.shots).sort((a, b) => a.width - b.width)
  const there = all.filter((shot) => !shot.problem)
  return html`${there.length > 0 && html`<div class="shots">${there.map((shot) => html`<figure class="${shot.width <= 600 ? 'phone' : 'wide'}">
<a href="${address(shot.file)}"><img src="${address(shot.file)}" alt="${widthName(shot.width)}: ${shot.label}"></a>
<figcaption>${widthName(shot.width)}${shot.label && html`: ${shot.label}`}</figcaption>
</figure>`)}</div>`}
${all.map((shot) => shot.problem && html`<p class="problem">${shot.problem}</p>`)}`
}

function recordings(proofs: Proof[]): Part {
  return proofs.map(({ video }) => {
    if (!video) return false
    if (video.absent) return html`<p class="quiet">The recording isn't here: ${video.file}. Recordings stay on the computer that made them.</p>`
    if (video.problem) return html`<p class="problem">${video.problem}</p>`
    return html`<video controls preload="metadata" src="${address(video.file)}"></video>
<p class="quiet">Recording: <a href="${address(video.file)}">${video.file}</a></p>`
  })
}

const TEST_RESULTS = { passed: 'Passed', failed: 'In a failed group', 'not-tested': 'Not tested' }

function criterionBlock(criterion: Criterion, task: Task): Part {
  const proofs = task.proofs.filter((each) => each.id === criterion.id)
  const elsewhere = criterion.tasks.filter((id) => id !== task.id)
  return html`<section class="criterion">
<div class="title"><h3>${criterion.id} ${criterion.text}</h3>${chip(criterion.status)}</div>
${criterion.why.map((why) => html`<p class="quiet">${why}</p>`)}
${elsewhere.length > 0 && html`<p class="quiet">Also see ${elsewhere.map((id) => html` <a href="../${id}/index.html">${id}</a>`)}.</p>`}
${proofs.some((each) => each.tests.length > 0) && html`<h4>Tests</h4>
<ul>${proofs.flatMap((proof) => proof.tests.map((name) => html`<li>${name} <strong>${TEST_RESULTS[proof.outcome]}</strong></li>`))}</ul>`}
${proofs.some((each) => each.outcome === 'failed' && each.tests.length > 1) && html`<p class="quiet">At least one of these failed. The result doesn't say which.</p>`}
${shots(proofs)}
${recordings(proofs)}
</section>`
}

const CHECK_NAMES: Record<CheckName, string> = {
  scope: 'Changed only what it was allowed to',
  code: 'The code has no errors',
  modules: 'The parts are kept apart',
  design: 'Uses only the approved look',
  unit: 'Its logic works in small tests',
  acceptance: 'Does what the brief says, in a browser',
  accessibility: 'Works for people with disabilities, as far as a machine can tell',
  appearance: 'Finished pages still look the same',
}

/** The same on every computer. Anything that isn't a time stays as it is. */
function time(text: string): string {
  const at = new Date(text)
  return Number.isNaN(at.getTime()) ? text : `${at.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' })} UTC`
}

function checkRows(task: Task): Part {
  const results = task.evidence!.checks
  return CHECKS.map((check) => {
    const own = results.filter((each) => each.check === check)
    const status: Status = own.some((each) => each.outcome === 'failed') ? 'failed'
      : own.length === 0 || own.some((each) => each.outcome === 'not-run') ? 'not-tested' : 'passed'
    const failures = own.flatMap((each) => each.failures)
    return html`<tr><th scope="row">${CHECK_NAMES[check]}</th><td>${chip(status)}${failures.length > 0 && html`<ul>${failures.map((each) => html`<li><code>${each}</code></li>`)}</ul>`}</td></tr>`
  })
}

function howBuilt(task: Task): Part {
  const { builtBy, hints, costUsd, finishedAt } = task.evidence!
  return html`<section class="card"><h2>How it was built</h2>
<dl>
<dt>Model</dt><dd>${builtBy.model}${builtBy.agentModel && html` (${builtBy.agentModel})`}</dd>
<dt>Attempts</dt><dd>${builtBy.attempts > 0 ? count(builtBy.attempts, 'attempt') : 'None, it worked already'}</dd>
<dt>Commit</dt><dd>${commitOf(task)}${task.saved?.problem && html` <span class="problem">${task.saved.problem}</span>`}</dd>
<dt>Lessons and guides given</dt><dd>${hints.length > 0 ? html`<ul>${hints.map((each) => html`<li>${each}</li>`)}</ul>` : 'None'}</dd>
<dt>Cost reported</dt><dd>${costUsd === null ? 'None' : `$${costUsd.toFixed(2)}`}</dd>
<dt>Finished</dt><dd>${time(finishedAt)}</dd>
</dl>
</section>
<section class="card"><h2>Checks</h2>
<table><tbody>${checkRows(task)}</tbody></table>
</section>`
}

const HEADLINES: Partial<Record<Status, string>> = {
  passed: 'Everything this task had to do was tested and passed',
  'works-already': 'Every test here passed, but not all of them were ever seen failing',
  'by-hand': 'Everything a machine can test here passed. The rest is for you to judge',
}

export function taskPage(report: Report, task: Task): string {
  const own = report.requirements.filter((requirement) => requirement.criteria.some((each) => task.criteria.includes(each.id)))
  const subjects = new Set(['Project', ...task.criteria, ...own.map((each) => each.id)])
  const gaps = report.gaps.filter((each) => each.task === task.id || subjects.has(each.subject))
  const status = worst(gaps.map((each) => each.status))
  // Results for something that was taken out of the brief since.
  const dropped = task.proofs.filter((proof) => !report.requirements.some((each) => each.criteria.some((criterion) => criterion.id === proof.id)))
  return page(
    `${task.id} ${task.title}: test evidence`,
    html`<p><a href="../index.html">All of ${report.name}</a></p>
<h1>${task.title}</h1>
<p class="quiet">Task ${task.id}${task.module && `, module ${task.module}`}</p>`,
    html`<section class="verdict ${status}">
<h2>${HEADLINES[status] ?? 'This task is not fully proven'}</h2>
${proofFor(report)}
${gaps.length > 0 && html`<ul>${gaps.map((each) => html`<li><strong>${each.subject}</strong> ${each.why}</li>`)}</ul>`}
</section>
${own.map((requirement) => html`<article id="${requirement.id}">
<div class="title"><h2>${requirement.title || requirement.id}</h2>${chip(requirement.status)}</div>
<p class="quiet">${requirement.id} in your brief</p>
<p class="words">${requirement.text || "The brief can't be read, so the words are missing."}</p>
${requirement.criteria.map((each) => criterionBlock(each, task))}
</article>`)}
${dropped.length > 0 && html`<article><h2>No longer in your brief</h2>
${dropped.map((proof) => html`<section class="criterion"><h3>${proof.id}</h3>
<ul>${proof.tests.map((name) => html`<li>${name}</li>`)}</ul>
${shots([proof])}
${recordings([proof])}
</section>`)}
</article>`}
${task.evidence && howBuilt(task)}`,
  )
}
