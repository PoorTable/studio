import type { Act } from './app.ts'
import { html } from './html.ts'
import { Said } from './pieces.ts'
import { NoSite, Site } from './site.ts'
import type { ColorChange, Direction, PageApp } from './types.ts'
import { changedColors, CORNERS, count } from './words.ts'

type Look = NonNullable<PageApp['look']>

/** The two or three looks to choose from. */
export function Directions({ look, direction, choose }: { look: Look; direction: number; choose(direction: number): void }) {
  const { directions } = look.proposal
  return html`
    <div class="directions" role="group" aria-label="Looks">
      ${directions.map((each, n) => html`
        <button key=${n} type="button" aria-pressed=${n === direction} onClick=${() => choose(n)}>
          <${Swatch} direction=${each} />
          <span><${Said} as="strong">${each.name}<//><${Said}>${each.idea}<//></span>
        </button>`)}
    </div>
    ${directions[direction] && html`<${Details} direction=${directions[direction]} />`}`
}

function Swatch({ direction: { colors, corners } }: { direction: Direction }) {
  const bar = (color: string) => html`<i style=${{ background: color, borderRadius: CORNERS[corners].small }}></i>`
  return html`<span class="swatch" aria-hidden="true" style=${{ background: colors.background }}>${bar(colors.primary)}${bar(colors.accent)}</span>`
}

function Details({ direction: { productName, voice, fonts } }: { direction: Direction }) {
  return html`
    <dl class="details">
      <dt>Name</dt><dd><${Said}>${productName}<//></dd>
      <dt>Voice</dt><dd><${Said}>${voice.join(', ')}<//></dd>
      <dt>Type</dt><dd><${Said}>${fonts.heading === fonts.body ? fonts.heading : `${fonts.heading}, with ${fonts.body}`}<//></dd>
    </dl>`
}

export function LookTab({ app, direction, act, busy }: { app: PageApp; direction: number; act: Act; busy: boolean }) {
  const { look, waiting } = app
  if (!look && app.step === 'look') {
    return html`<${NoSite} title="Your looks come next" text="You get two or three looks here, each on a real page of your app. You pick one, or say what should be different." />`
  }
  if (!look) {
    return html`<${NoSite} title="The look comes after the brief" text="Once you've approved the brief, you get two or three looks here, each on a real page of your app. You pick one." />`
  }
  const approved = look.approved !== null
  const shown = look.proposal.directions[look.approved ?? direction]
  const page = look.pages[look.approved ?? direction]
  const changes = look.changed.filter((each) => each.direction === (look.approved ?? direction))
  if (!shown) return null
  return html`
    ${page ? html`<${Site} address=${page} title=${`${shown.name}, on a page of your app`} />` : html`<${Card} direction=${shown} />`}
    ${changes.length > 0 && html`<${Changes} changes=${changes} />`}
    ${approved ? html`<p class="under"><span>You approved <${Said} as="strong">${shown.name}<//>. Every page and later feature follows this look.</span></p>` : html`
      <div class="under">
        <span>Every page and later feature follows this look. After you approve, Studio builds without you.</span>
        ${waiting?.for === 'look'
          ? html`<button type="button" class="dark" aria-disabled=${busy} onClick=${() => busy || act({ do: 'approve-look', direction })}>Approve and build</button>`
          : html`<span>You can approve it when Studio has finished changing it.</span>`}
      </div>`}`
}

/** Before and after, so that nobody approves a color without knowing that Studio chose it. */
function Changes({ changes }: { changes: ColorChange[] }) {
  return html`
    <p class="changes">
      ${changes.map(({ color, from, to }) => html`<span key=${color} aria-hidden="true"><i style=${{ background: from }}></i>→<i style=${{ background: to }}></i></span>`)}
      ${changedColors(changes)}
    </p>`
}

/** For when the page of a look isn't running, such as after it was approved. */
function Card({ direction }: { direction: Direction }) {
  const { colors } = direction
  const names = [['background', 'Background'], ['surface', 'Surface'], ['text', 'Text'], ['primary', 'Main'], ['accent', 'Accent']] as const
  return html`
    <article class="paper">
      <div><${Said} as="h2" class="display">${direction.name}<//><${Said} as="p" class="lead">${direction.idea}<//></div>
      <ul class="colors" aria-label=${count(names.length, 'color')}>
        ${names.map(([name, label]) => html`<li><i style=${{ background: colors[name], borderRadius: CORNERS[direction.corners].large }}></i><span>${label}</span></li>`)}
      </ul>
      <${Details} direction=${direction} />
    </article>`
}
