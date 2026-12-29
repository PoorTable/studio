import { useEffect, useRef, useState } from 'preact/hooks'
import type { Act } from './app.ts'
import { asBrief, formOf, isDraftOf, readDraft, sameBrief, standingOf, tidied, type BriefDraft, usedIds, versionOf, writeDraft } from './brief-draft.ts'
import { BriefForm } from './brief-form.ts'
import { html, type Children } from './html.ts'
import { Said } from './pieces.ts'
import type { Brief, PageApp } from './types.ts'

/** The user's unsent changes, which the browser keeps. `kept` is false when it can't. */
function useDraft(app: string): { draft: BriefDraft | null; kept: boolean; set(draft: BriefDraft | null): void } {
  const [draft, setDraft] = useState(() => readDraft(app))
  const [kept, setKept] = useState(true)
  useEffect(() => {
    const change = ({ key }: StorageEvent) => { if (isDraftOf(app, key)) setDraft(readDraft(app)) }
    addEventListener('storage', change)
    return () => removeEventListener('storage', change)
  }, [app])
  return {
    draft, kept,
    set: (next) => {
      setDraft(next)
      setKept(writeDraft(app, next))
    },
  }
}

export function BriefTab({ app, act, busy }: { app: PageApp; act: Act; busy: boolean }) {
  const { draft, kept, set } = useDraft(app.id)
  const opened = useRef(false)
  const standing = standingOf(draft, app)
  const over = draft !== null && app.brief !== null && standing === 'none'
  // Studio has these changes now, so there's nothing left to keep.
  useEffect(() => { if (over) set(null) }, [over])
  if (!app.brief) return html`<${NoBrief} app=${app} />`

  const theirs = app.brief
  const fits = standing === 'fits' ? draft : null
  const brief = fits?.kept ?? theirs
  const open = app.waiting?.for === 'brief'
  // The form and some buttons go away with their use, and the focus shouldn't go too.
  const steady = () => document.getElementById('work')?.focus({ preventScroll: true })
  const change = (next: BriefDraft | null) => {
    set(next)
    steady()
  }
  const edit = () => {
    opened.current = true
    set({ from: theirs, kept: fits?.kept ?? null, form: formOf(brief) })
  }
  const keep = (next: Brief) => change(sameBrief(next, tidied(theirs)) ? null : { from: theirs, kept: next, form: null })
  const approve = async () => { if (await act({ do: 'approve-brief', brief })) set(null) }

  if (fits?.form) {
    return html`<${BriefForm} form=${fits.form} change=${(form: BriefDraft['form']) => set({ ...fits, form })} ids=${() => usedIds(app)} opened=${opened.current} kept=${kept}
      save=${() => keep(asBrief(fits.form!))} cancel=${() => change(fits.kept ? { ...fits, form: null } : null)} />`
  }
  return html`
    ${draft && standing !== 'fits' && standing !== 'none' && html`<${Unsent} draft=${draft} standing=${standing} use=${() => change({ ...draft, from: theirs })} drop=${() => change(null)} />`}
    <article class="paper">
      <${ReadBrief} brief=${brief} />
      ${open && html`
        <p><strong>Only the numbered points get built and tested.</strong> If something is missing there, add it before you approve.</p>
        <div class="buttons end">
          <button type="button" class="dark" aria-disabled=${busy} onClick=${() => busy || approve()}>Approve the brief</button>
          <button type="button" class="outline" onClick=${edit}>Change it</button>
          ${fits
            ? html`<span class="muted">This includes your changes.</span><button type="button" class="plain" onClick=${() => change(null)}>Undo my changes</button>`
            : html`<span class="muted">Nothing gets built before you approve this.</span>`}
        </div>`}
      ${!open && app.step !== 'questions' && app.step !== 'brief' && html`<p class="muted">You approved this brief. ${app.step === 'done' ? 'To add something, describe it in the conversation.' : ''}</p>`}
    </article>`
}

const UNSENT = {
  'later': { title: 'You have changes that aren\'t sent yet', text: 'They\'re kept here. You can go on with them as soon as Studio waits for your approval.' },
  'changed': { title: 'This brief changed after you started changing it', text: 'Below is the new one, without your changes. You can use your version instead, which replaces all of it.' },
  'approved-without': { title: 'This brief was approved without your last changes', text: 'Below is the one that counts. If something from yours is missing, describe it in the conversation.' },
}

function Unsent({ draft, standing, use, drop }: { draft: BriefDraft; standing: keyof typeof UNSENT; use(): void; drop(): void }) {
  const { title, text } = UNSENT[standing]
  return html`
    <section class="card ask" role="status">
      <h2>${title}</h2>
      <p>${text}</p>
      <details><summary>See my version</summary><article class="paper"><${ReadBrief} brief=${versionOf(draft)} /></article></details>
      <div class="buttons">
        ${standing === 'changed' && html`<button type="button" class="dark" onClick=${use}>Use my version</button>`}
        <button type="button" class="light" onClick=${drop}>Throw mine away</button>
      </div>
    </section>`
}

function ReadBrief({ brief }: { brief: Brief }) {
  const [title, rest] = titleOf(brief.summary)
  return html`
    <div class="intro"><${Said} as="h2" class=${`display ${title.length > 110 ? 'long' : ''}`}>${title}<//>${rest && html`<${Said} as="p" class="lead">${rest}<//>`}<p><span class="muted">For </span><${Said}>${brief.audience}<//></p></div>
    <section class="list">
      <h3>What it must do</h3>
      ${brief.requirements.map(({ id, title, text, criteria }) => html`
        <div key=${id} class="requirement">
          <div class="heading"><${Said} as="h4">${title}<//><span class="muted">${id}</span></div>
          ${text !== title && html`<${Said} as="p">${text}<//>`}
          <ul>${criteria.map((each) => html`<li key=${each.id}><span class="muted">${each.test === 'browser' ? 'Tested: ' : 'You check: '}</span><${Said}>${each.text}<//></li>`)}</ul>
        </div>`)}
    </section>
    <div class="columns">
      <${Column} title="Name"><${Said}>${brief.name ?? 'None yet. Each look suggests one.'}<//><//>
      <${Column} title="Pages"><${Lines} items=${brief.pages.map(({ name, purpose }) => `${name}: ${purpose}`)} /><//>
      <${Column} title="What it saves"><${Lines} items=${brief.data.map(({ name, fields }) => `${name}: ${fields.join(', ')}`)} none="Nothing" /><//>
      <${Column} title="Studio assumed"><${Lines} items=${brief.assumptions} none="Nothing" /><//>
      <${Column} title="Left out for now"><${Lines} items=${brief.outOfScope} none="Nothing" /><//>
    </div>`
}

function Column({ title, children }: { title: string; children: Children }) {
  return html`<div><h3>${title}</h3>${children}</div>`
}

function Lines({ items, none = '' }: { items: string[]; none?: string }) {
  return items.length === 0 ? html`<span class="muted">${none}</span>` : html`<ul>${items.map((each) => html`<${Said} as="li">${each}<//>`)}</ul>`
}

/** The first sentence is the title, unless there's only one. */
function titleOf(summary: string): [string, string] {
  const [, first, rest] = /^(.{8,110}?)[.!]\s+(.+)$/s.exec(summary) ?? []
  return first && rest ? [first, rest] : [summary.replace(/\.$/, ''), '']
}

function NoBrief({ app }: { app: PageApp }) {
  const waits = 'Comes from your answers'
  return html`
    <article class="paper">
      <div class="intro"><h2 class="display">Your brief comes next</h2><p class="lead">When the questions are answered, Studio puts everything on this one page. You can change it, and nothing gets built before you approve it.</p></div>
      <section class="list">
        <h3>What it must do</h3>
        <div class="requirement open"><h4>Each thing your website has to do</h4><p>With how it will be tested</p></div>
        <div class="requirement open"><h4>In your words, as far as possible</h4><p>${waits}</p></div>
      </section>
      <div class="columns open">
        ${['Pages', 'Studio assumed', 'Left out for now'].map((title) => html`<${Column} title=${title}><span class="muted">${waits}</span><//>`)}
      </div>
      <p class="muted">${app.waiting?.for === 'answer' ? `Question ${app.waiting.number} of at most ${app.waiting.atMost}.` : app.step === 'brief' ? 'Studio is writing it now.' : ''}</p>
    </article>`
}
