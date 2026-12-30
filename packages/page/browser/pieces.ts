// Small pieces that several screens share.
import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { html, type Children } from './html.ts'

const PATHS = {
  plus: 'M10 4v12M4 10h12',
  sliders: 'M3 6h6.6M14.4 6H17M3 14h2.6M10.4 14H17M12 3.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 1 0 0-4.8zM8 11.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 1 0 0-4.8z',
  book: 'M10 5.4C8.400 4.200 6.200 3.700 3.500 3.700v11.200c2.700 0 4.900.5 6.500 1.700 1.600-1.200 3.800-1.700 6.500-1.700V3.700c-2.700 0-4.900.5-6.500 1.700zM10 5.400v11.200',
  lock: 'M5 9h10v7H5zM7 9V6.5a3 3 0 0 1 6 0V9',
  up: 'M10 16V4M5 9l5-5 5 5',
  open: 'M8 4H4v12h12v-4M11 4h5v5M16 4l-7 7',
  tick: 'M4.5 10.5 8.5 14.5 15.5 6',
  cross: 'M5.500 5.500l9 9M14.500 5.500l-9 9',
  eye: 'M2.5 10s2.800-5 7.500-5 7.500 5 7.500 5-2.800 5-7.500 5-7.500-5-7.500-5zM10 7.800a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 1 0 0-4.400z',
  dot: 'M10 6.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 1 0 0-7z',
}

export function Icon({ name, size = 20 }: { name: keyof typeof PATHS; size?: number }) {
  return html`<svg width=${size} height=${size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS[name]} /></svg>`
}

export function Logo() {
  return html`<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><rect x="1" y="1" width="16" height="16" rx="5" fill="#19191b" /><rect x="9" y="9" width="16" height="16" rx="5" fill="#ff6a3d" /><rect x="9" y="9" width="8" height="8" rx="2.5" fill="#ffffff" /></svg>`
}

/** Text from an agent or a generated project. It can be long, odd or misleading, but only ever text. */
export function Said({ children, as: Tag = 'span', class: name = '' }: { children: Children; as?: string; class?: string }) {
  return html`<${Tag} class=${`said ${name}`}>${children}<//>`
}

/** The same with buttons below it. However long it is, they stay in view and the text scrolls. */
export function LongSaid({ children, as: Tag }: { children: Children; as: string }) {
  const text = useRef<HTMLElement>(null)
  useEffect(() => {
    const { current } = text
    // Not every browser lets a keyboard into something that scrolls.
    if (current && current.scrollHeight > current.clientHeight) current.tabIndex = 0
    else current?.removeAttribute('tabindex')
  })
  return html`<${Tag} ref=${text} class="said long">${children}<//>`
}

/** A heading that gets the focus when a new screen opens, so that keyboards and screen readers start there. */
export function Heading({ children, class: name = '', focus = true }: { children: Children; class?: string; focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus && document.body.dataset.moved) heading.current?.focus({ preventScroll: true })
  }, [])
  return html`<h1 ref=${heading} tabindex="-1" class=${name}>${children}</h1>`
}

/** What was typed but not sent, so that looking at another screen doesn't lose it. */
const drafts = new Map<string, string>()

/**
 * The box for messages. Enter sends, and Shift and Enter start a new line.
 * `about` is what the text is for. When that changes, the box stays, but what was typed doesn't move on to something else.
 */
export function Composer({ about, label, placeholder, busy, closed = false, send, focus = false }: {
  about: string; label: string; placeholder: string; busy: boolean; closed?: boolean; send(text: string): Promise<boolean>; focus?: boolean
}) {
  const [, redraw] = useState(0)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (focus) box.current?.focus() }, [])
  const text = drafts.get(about) ?? ''
  const change = (value: string) => {
    drafts.set(about, value)
    redraw((n) => n + 1)
  }
  const submit = async () => {
    if (busy || closed || !text.trim()) return
    // Whatever was added in the meantime stays.
    if (await send(text.trim()) && drafts.get(about) === text) change('')
  }
  return html`
    <form class="composer" onSubmit=${(event: Event) => { event.preventDefault(); void submit() }}>
      <label class="hidden" for="say">${label}</label>
      <textarea ref=${box} id="say" rows="2" maxlength="20000" value=${text} placeholder=${placeholder} readonly=${closed}
        onInput=${(event: TargetedEvent<HTMLTextAreaElement>) => change(event.currentTarget.value)} onKeyDown=${sendOnEnter(submit)} />
      <button type="submit" class="round" aria-label="Send" aria-disabled=${busy || closed || !text.trim()}><${Icon} name="up" /></button>
    </form>`
}

export function sendOnEnter(submit: () => void) {
  return (event: KeyboardEvent) => {
    // While someone is composing a character, Enter belongs to that.
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    submit()
  }
}

export function Switch({ checked, change, name, children }: { checked: boolean; change(checked: boolean): void; name: string; children: Children }) {
  return html`
    <label class="switch">
      <input type="checkbox" checked=${checked} onChange=${(event: TargetedEvent<HTMLInputElement>) => change(event.currentTarget.checked)} />
      <span><strong>${name}.</strong> ${children}</span>
    </label>`
}

/** A dot that says that Studio is at work. */
export function Doing({ children }: { children: Children }) {
  return html`<span class="doing"><span class="pulse" aria-hidden="true"></span><${Said}>${children}<//></span>`
}
