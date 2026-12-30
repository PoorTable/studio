// A mark and a picture for each app, drawn from the colors of its own look.
import { isDark, mix } from './colors.ts'
import { html } from './html.ts'
import type { Card } from './types.ts'
import { CORNERS } from './words.ts'

type Shapes = NonNullable<Card['look']>

/** Always the same number for the same app. */
function pick(id: string, choices: number): number {
  let number = 204
  for (const sign of id) number = Math.imul(number ^ sign.codePointAt(0)!, 16_777_619)
  return (number >>> 16) % choices
}

const MARKS = [
  ({ primary, accent, corners }: Shapes) => {
    const r = Number.parseInt(CORNERS[corners].small) * 0.85
    return html`<svg width="30" height="26" viewBox="0 0 30 26" aria-hidden="true"><rect x="1" y="1" width="17" height="17" rx=${r} fill=${primary} /><rect x="12" y="8" width="17" height="17" rx=${r} fill=${accent} /></svg>`
  },
  ({ primary, accent }: Shapes) => html`
    <svg width="28" height="26" viewBox="0 0 28 26" aria-hidden="true"><path d="M7 20V8M15 17V4M23 20V9" stroke=${primary} stroke-width="2.4" stroke-linecap="round" />
      <circle cx="4.8" cy="20" r="3.6" fill=${primary} /><circle cx="12.8" cy="17" r="3.6" fill=${accent} /><circle cx="20.8" cy="20" r="3.6" fill=${primary} /></svg>`,
  ({ primary, accent, corners }: Shapes) => {
    const r = Number.parseInt(CORNERS[corners].small) / 2
    return html`<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><rect x="1" y="1" width="11" height="15" rx=${r} fill=${primary} /><rect x="14" y="1" width="11" height="7" rx=${r} fill=${primary} /><rect x="14" y="10" width="11" height="15" rx=${r} fill=${accent} /><rect x="1" y="18" width="11" height="7" rx=${r} fill=${primary} /></svg>`
  },
  ({ primary, accent }: Shapes) => html`
    <svg width="28" height="26" viewBox="0 0 28 26" aria-hidden="true"><circle cx="10" cy="13" r="9" fill=${primary} /><path d="M18 4a9 9 0 0 1 0 18z" fill=${accent} /></svg>`,
]

const PICTURES = [
  ({ background, primary, accent }: Shapes) => {
    const empty = mix(background, isDark(background) ? '#ffffff' : '#fffdf5', isDark(background) ? 0.8 : 0.3)
    const line = isDark(background) ? mix(background, '#ffffff', 0.3) : mix(background, '#000000', 0.18)
    const rows = ['2330300', '1213300', '0332100'].map((row, y) => [...row].map((kind, x) => ({ kind: Number(kind), x: 92 + x * 30, y: 28 + y * 32 })))
    return html`${rows.flat().map(({ kind, x, y }) => html`
      <rect x=${x} y=${y} width="24" height="24" rx="7" fill=${empty} />
      ${(kind & 2) > 0 && html`<path d=${`M${x + 7} ${y}h5v24h-5a7 7 0 0 1-7-7v-10a7 7 0 0 1 7-7z`} fill=${primary} />`}
      ${(kind & 1) > 0 && html`<path d=${`M${x + 12} ${y}h5a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7h-5z`} fill=${accent} />`}`)}
      ${[36, 68, 100].map((y) => html`<rect x="22" y=${y} width="52" height="8" rx="4" fill=${line} />`)}`
  },
  ({ background, primary, accent }: Shapes) => html`
    ${[38, 54, 70, 86, 102].map((y) => html`<path d=${`M0 ${y}H320`} stroke=${mix(background, primary, 0.68)} stroke-width="1.500" />`)}
    ${[86, 70, 78, 54, 62, 46].map((y, n) => html`
      <path d=${`M${61 + n * 46} ${y}v-36`} stroke=${n % 3 === 2 ? accent : primary} stroke-width="4" stroke-linecap="round" />
      <ellipse cx=${52 + n * 46} cy=${y} rx="11" ry="8.500" fill=${n % 3 === 2 ? accent : primary} />`)}`,
  ({ background, primary, accent }: Shapes) => html`
    <rect x="24" y="20" width="84" height="100" rx="10" fill=${primary} /><rect x="120" y="20" width="84" height="44" rx="10" fill=${mix(primary, background, 0.5)} />
    <rect x="120" y="76" width="84" height="44" rx="10" fill=${primary} /><rect x="216" y="20" width="84" height="100" rx="10" fill=${mix(accent, '#19191b', 0.55)} />
    ${[42, 58, 74, 90].map((x) => html`<path d=${`M${x} 34v72`} stroke=${background} stroke-width="4" stroke-linecap="round" stroke-dasharray="1 12" />`)}
    ${[38, 60, 82, 104].flatMap((y) => [236, 258, 280].map((x) => html`<circle cx=${x} cy=${y} r="7" fill=${accent} />`))}`,
  ({ background, primary, accent }: Shapes) => html`
    <circle cx="96" cy="70" r="46" fill=${primary} /><path d="M160 24a46 46 0 0 1 0 92z" fill=${accent} /><path d="M160 24a46 46 0 0 0 0 92z" fill=${mix(primary, background, 0.45)} />
    <circle cx="240" cy="70" r="20" fill=${primary} /><circle cx="284" cy="70" r="12" fill=${accent} />`,
]

/** The app's mark in the strip. An app without a look yet has an empty place with its first letter. */
export function Mark({ app }: { app: Card }) {
  if (!app.look) return html`<span class="mark empty" aria-hidden="true">${[...app.name][0]?.toUpperCase()}</span>`
  return html`<span class="mark" style=${{ background: app.look.background }}>${MARKS[pick(app.id, MARKS.length)]!(app.look)}</span>`
}

/** The picture on the app's card. */
export function Picture({ app }: { app: Card }) {
  const { look } = app
  return html`
    <svg class="picture" viewBox="0 0 320 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style=${{ background: look?.background ?? '#ecece7' }}>
      ${look ? PICTURES[pick(app.id, PICTURES.length)]!(look) : SKETCH}
    </svg>`
}

/** An empty page, for an app without a look. */
const SKETCH = html`
  <g fill="none" stroke="#b5b5ae" stroke-width="2" stroke-dasharray="6 5"><rect x="84" y="22" width="152" height="140" rx="10" /><rect x="100" y="56" width="120" height="34" rx="6" /><rect x="100" y="100" width="54" height="50" rx="6" /><rect x="166" y="100" width="54" height="50" rx="6" /></g>
  <path d="M101 39h34M196 39h24" stroke="#b5b5ae" stroke-width="4" stroke-linecap="round" />`
