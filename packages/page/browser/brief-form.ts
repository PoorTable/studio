import type { TargetedEvent } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import type { Form } from './brief-draft.ts'
import { html } from './html.ts'
import { idsIn, nextCriterion, nextRequirement } from './ids.ts'
import { Icon } from './pieces.ts'
import type { Brief, Requirement } from './types.ts'

/** The brief as a form. The browser checks that nothing needed is empty. */
export function BriefForm({ form, change: set, ids, opened, kept, save, cancel }: {
  form: Form; change(form: Form): void
  /** Every id that this app used so far. */
  ids(): string[]
  /** Whether the user just opened it, rather than came back to it. */
  opened: boolean
  /** Whether the browser keeps what's typed here. */
  kept: boolean
  save(): void; cancel(): void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (opened) heading.current?.focus() }, [])
  const { brief: draft, assumptions, outOfScope } = form
  const change = (changes: Partial<Brief>) => set({ ...form, brief: { ...draft, ...changes } })
  const { requirements, pages, data } = draft
  const used = () => [...ids(), ...idsIn(draft)]

  const requirement = (id: string, changes: Partial<Requirement>) => change({ requirements: requirements.map((each) => (each.id === id ? { ...each, ...changes } : each)) })
  const add = () => {
    const id = nextRequirement(used())
    change({ requirements: [...requirements, { id, title: '', text: '', criteria: [{ id: `${id}.1`, text: '', test: 'browser' }] }] })
  }
  const submit = (event: Event) => {
    event.preventDefault()
    save()
  }

  return html`
    <form class="paper brief-form" onSubmit=${submit}>
      <h2 ref=${heading} tabindex="-1" class="display">Change the brief</h2>
      <${Field} label="What it is" value=${draft.summary} rows="3" change=${(summary: string) => change({ summary })} />
      <${Field} label="Who it's for" value=${draft.audience} change=${(audience: string) => change({ audience })} />
      <${Field} label="Name, if you have one" value=${draft.name ?? ''} optional change=${(name: string) => change({ name })} />
      <h3>What it must do</h3>
      ${requirements.map((each) => html`
        <fieldset key=${each.id}>
          <legend>${each.id}</legend>
          ${requirements.length > 1 && html`<${Remove} what=${`${each.id}, ${each.title || 'without a name'}`} remove=${() => change({ requirements: requirements.filter(({ id }) => id !== each.id) })} />`}
          <${Field} label="Name" value=${each.title} change=${(title: string) => requirement(each.id, { title })} />
          <${Field} label="In your words" value=${each.text} optional change=${(text: string) => requirement(each.id, { text })} />
          ${each.criteria.map((criterion) => {
            const set = (changes: Partial<typeof criterion>) => requirement(each.id, { criteria: each.criteria.map((other) => (other === criterion ? { ...other, ...changes } : other)) })
            return html`
              <div key=${criterion.id} class="criterion">
                <${Field} label="How you can tell it works" value=${criterion.text} change=${(text: string) => set({ text })} />
                <label><span>Who checks it</span><select value=${criterion.test} onChange=${(event: TargetedEvent<HTMLSelectElement>) => set({ test: event.currentTarget.value as typeof criterion.test })}>
                  <option value="browser">Studio, in a browser</option><option value="by-hand">You, by hand</option>
                </select></label>
                ${each.criteria.length > 1 && html`<${Remove} what=${`"${criterion.text}"`} remove=${() => requirement(each.id, { criteria: each.criteria.filter((other) => other !== criterion) })} />`}
              </div>`
          })}
          <button type="button" class="plain" onClick=${() => requirement(each.id, { criteria: [...each.criteria, { id: nextCriterion(each.id, used()), text: '', test: 'browser' }] })}><${Icon} name="plus" size=${18} />Another way to tell</button>
        </fieldset>`)}
      <button type="button" class="outline" onClick=${add}><${Icon} name="plus" size=${18} />Add something it must do</button>
      <h3>Pages</h3>
      ${pages.map((page, n) => html`
        <div key=${page.path} class="page-row">
          <${Field} label="Page" value=${page.name} change=${(name: string) => change({ pages: pages.map((each, k) => (k === n ? { ...each, name } : each)) })} />
          <${Field} label="What it's for" value=${page.purpose} change=${(purpose: string) => change({ pages: pages.map((each, k) => (k === n ? { ...each, purpose } : each)) })} />
          ${pages.length > 1 && html`<${Remove} what=${`the page ${page.name}`} remove=${() => change({ pages: pages.filter((each) => each !== page) })} />`}
        </div>`)}
      ${data.length > 0 && html`<h3>What it saves</h3>`}
      ${data.map((each, n) => html`<${Field} key=${n} label=${each.name} value=${each.fields.join(', ')} change=${(text: string) => change({ data: data.map((other, k) => (k === n ? { ...other, fields: text.split(/,\s*/) } : other)) })} />`)}
      <h3>The rest</h3>
      <${Field} label="Studio assumed, one per line" value=${assumptions} rows="4" optional long change=${(assumptions: string) => set({ ...form, assumptions })} />
      <${Field} label="Left out for now, one per line" value=${outOfScope} rows="4" optional long change=${(outOfScope: string) => set({ ...form, outOfScope })} />
      <div class="buttons end"><button type="submit" class="dark">Keep these changes</button><button type="button" class="outline" onClick=${cancel}>Cancel</button><span class=${kept ? 'muted' : 'warn'}>${kept ? 'You approve it in the next step.' : 'Your browser can\'t keep these changes for you, so finish them before you leave this page.'}</span></div>
    </form>`
}

function Field({ label, value, change, rows = '1', optional = false, long = false }: {
  label: string; value: string; change(value: string): void; rows?: string; optional?: boolean; long?: boolean
}) {
  return html`
    <label class="field"><span>${label}</span><textarea rows=${rows} maxlength=${long ? 10_000 : 500} required=${!optional} value=${value}
      onInput=${({ currentTarget }: TargetedEvent<HTMLTextAreaElement>) => {
        // Spaces alone would pass as filled in.
        currentTarget.setCustomValidity(!optional && !currentTarget.value.trim() ? 'Fill this in, or remove it.' : '')
        change(currentTarget.value)
      }} /></label>`
}

function Remove({ what, remove }: { what: string; remove(): void }) {
  return html`<button type="button" class="remove" aria-label=${`Remove ${what}`} title="Remove" onClick=${remove}><${Icon} name="cross" size=${18} /></button>`
}
