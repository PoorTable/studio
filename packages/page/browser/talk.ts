// The left side of an app: what was said, what Studio needs, and where the user can say more.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Act } from './app.ts'
import { html } from './html.ts'
import { Directions } from './look.ts'
import { Composer, Doing, LongSaid, Said } from './pieces.ts'
import { Parts } from './parts.ts'
import { appLink, modelsLink, type Tab } from './route.ts'
import { Outcome } from './tests.ts'
import type { Message, PageApp, Waiting } from './types.ts'
import { ended, partsOf, TOPICS } from './words.ts'

type Question = Extract<Waiting, { for: 'answer' }>
type Help = Extract<Waiting, { for: 'help' }>
type Stop = Extract<Waiting, { for: 'sign-in' | 'limit' | 'problem' }>

export function Talk({ app, tab, act, busy, direction, choose }: { app: PageApp; tab: Tab; act: Act; busy: boolean; direction: number; choose(direction: number): void }) {
  const { waiting, step } = app
  const paused = !app.running && waiting === null && step !== 'done'
  const inParts = step === 'building' && app.tasks.length > 0
  const [ownFor, setOwnFor] = useState<string | null>(null)
  const own = waiting?.for === 'help' && (waiting.choices.length === 0 || ownFor === waiting.question)
  // Before the looks, because those fill the whole side.
  const early = step === 'look'
  const now = app.running && app.doing && !(inParts && waiting === null) && html`
    <div class="now"><${Doing}>${app.doing}<//>${!inParts && html`<button type="button" class="quiet" aria-disabled=${busy} onClick=${() => busy || act({ do: 'pause' })}>Pause</button>`}</div>`
  return html`
    <section id="talk" class="talk" tabindex="-1" aria-label="Conversation">
      <div class="said-so-far">
        <${Messages} app=${app} />
        ${early && now}
        ${step === 'look' && app.look && app.look.approved === null && html`<${Directions} look=${app.look} direction=${direction} choose=${choose} />`}
        ${inParts && html`<${Parts} app=${app} paused=${paused} act=${act} busy=${busy} />`}
        ${step === 'done' && html`<${Outcome} app=${app} />`}
        ${waiting?.for === 'answer' && html`<${QuestionCard} key=${waiting.number} waiting=${waiting} act=${act} busy=${busy} />`}
        ${paused && !inParts && html`<${PausedCard} act=${act} busy=${busy} />`}
        ${!early && now}
      </div>
      ${waiting?.for === 'help' && html`<${HelpCard} key=${waiting.question} app=${app} waiting=${waiting} act=${act} busy=${busy} own=${own} writeOwn=${() => setOwnFor(waiting.question)} />`}
      ${waiting && 'detail' in waiting && html`<${StopCard} id=${app.id} waiting=${waiting} act=${act} busy=${busy} />`}
      ${!own && html`<${Say} app=${app} act=${act} busy=${busy} direction=${direction} tab=${tab} />`}
      <p class="hidden" role="status">${newsOf(app)}</p>
    </section>`
}

/** What a screen reader says when something changes. */
function newsOf({ waiting, doing, step, tasks }: PageApp): string {
  switch (waiting?.for) {
    case 'answer': case 'help': return `Studio asks: ${waiting.question}`
    case 'brief': return 'The brief is ready for you to approve.'
    case 'look': return 'The looks are ready for you to approve.'
    case 'sign-in': case 'limit': case 'problem': return waiting.detail
    default: return step === 'done' ? `${ended(partsOf(tasks))}.` : (doing ?? '')
  }
}

function Messages({ app }: { app: PageApp }) {
  const { conversation, idea, waiting, step } = app
  const all: Pick<Message, 'from' | 'text'>[] = conversation.some(({ text }) => text === idea) ? [...conversation] : [{ from: 'user', text: idea }, ...conversation]
  // The question has a card of its own while it's open.
  if (waiting && 'question' in waiting) {
    const asked = typeof waiting.question === 'string' ? waiting.question : waiting.question.question
    if (all.at(-1)?.from === 'studio' && all.at(-1)?.text === asked) all.pop()
  }
  // Later steps have more to show than old answers, so only the latest news stays open.
  const latest = all.findLastIndex(({ from }) => from === 'user')
  const start = step === 'questions' ? Math.max(0, all.length - 9) : latest === all.length - 1 ? latest : Math.max(latest + 1, all.length - 3)
  const show = (messages: typeof all) => messages.map(({ from, text }) => html`<${Said} as="p" class=${`message ${from}`}>${from === 'user' && html`<span class="hidden">You: </span>`}${text}<//>`)
  return html`
    ${start > 0 && html`<details class="earlier"><summary>Earlier in this conversation</summary><div>${show(all.slice(0, start))}</div></details>`}
    <div class="messages" role="log">${show(all.slice(start))}</div>`
}

function QuestionCard({ waiting: { question, number, atMost }, act, busy }: { waiting: Question; act: Act; busy: boolean }) {
  const [sent, setSent] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.closest('.card')?.scrollIntoView({ block: 'nearest' })
    // The button that answered the last question is gone, and the focus with it.
    if (number > 1 && [document.body, document.getElementById('talk')].includes(document.activeElement as HTMLElement)) heading.current?.focus({ preventScroll: true })
  }, [])
  const answer = async (text: string | null) => {
    if (sent || busy) return
    setSent(true)
    if (!await act({ do: 'answer', answer: text })) setSent(false)
  }
  return html`
    <div class="card question" aria-busy=${sent || busy}>
      <div><h2 ref=${heading} tabindex="-1"><${Said}>${question.question}<//></h2><span class="muted">About ${TOPICS[question.topic]}. Question ${number} of at most ${atMost}.</span></div>
      <div class="choices">
        ${question.choices.map((choice) => html`<button type="button" onClick=${() => answer(choice)}><${Said}>${choice}<//></button>`)}
        <button type="button" class="decide" onClick=${() => answer(null)}><strong>You decide</strong><${Said} class="muted">I'd go with: ${question.suggestion}<//></button>
      </div>
    </div>`
}

function HelpCard({ app, waiting: { question, choices }, act, busy, own, writeOwn }: { app: PageApp; waiting: Help; act: Act; busy: boolean; own: boolean; writeOwn(): void }) {
  const answer = (text: string) => act({ do: 'help', answer: text })
  return html`
    <div class="card ask">
      <${LongSaid} as="h2">${question}<//>
      ${choices.length > 0 && html`<div class="buttons">
        ${choices.map((choice, n) => html`<button type="button" class=${n === 0 ? 'dark' : 'light'} aria-disabled=${busy} onClick=${() => busy || answer(choice)}><${Said}>${choice}<//></button>`)}
      </div>`}
      ${own && html`<${Composer} about=${`${app.id} help ${question}`} label="Your own answer" placeholder="Answer in your own words" busy=${busy} send=${answer} focus=${choices.length > 0} />`}
      ${(app.running || !own) && html`<span>${app.running && 'The rest carries on. '}${!own && html`<button type="button" class="link" onClick=${writeOwn}>Something else</button>`}</span>`}
    </div>`
}

const STOPS = {
  'sign-in': { title: 'You need to sign in', next: 'I\'ve done that' },
  'limit': { title: 'Reached a limit you set', next: 'Go on' },
  'problem': { title: 'I had to stop', next: 'Try again' },
}

function StopCard({ id, waiting, act, busy }: { id: string; waiting: Stop; act: Act; busy: boolean }) {
  const { title, next } = STOPS[waiting.for]
  const go = html`<button type="button" class=${waiting.for === 'limit' ? 'light' : 'dark'} aria-disabled=${busy} onClick=${() => busy || act({ do: 'continue' })}>${next}</button>`
  return html`
    <div class="card ask">
      <h2>${title}</h2>
      <${LongSaid} as="p">${waiting.detail}<//>
      <div class="buttons">
        ${waiting.for === 'limit' && html`<a class="button dark" href=${modelsLink(id)}>Change the limits</a>`}
        ${go}
        ${waiting.for === 'problem' && html`<a class="button light" href=${modelsLink(id)}>Choose another model</a>`}
      </div>
      <span>Finished work is kept.</span>
    </div>`
}

function PausedCard({ act, busy }: { act: Act; busy: boolean }) {
  return html`
    <div class="card row">
      <strong class="big">Paused</strong>
      <button type="button" class="outline" aria-disabled=${busy} onClick=${() => busy || act({ do: 'continue' })}>Resume</button>
    </div>`
}

/** The box at the bottom. What it sends depends on what Studio can use at that moment. */
function Say({ app, act, busy, direction, tab }: { app: PageApp; act: Act; busy: boolean; direction: number; tab: Tab }) {
  const { id, step, waiting, look } = app
  switch (step) {
    case 'questions':
      return html`<${Composer} key="answer" about=${`${id} answer ${waiting?.for === 'answer' ? waiting.question.question : ''}`} label="Your answer" placeholder=${waiting?.for === 'answer' ? 'Answer in your own words' : 'The next question comes first'} busy=${busy} closed=${waiting?.for !== 'answer'} send=${(text: string) => act({ do: 'answer', answer: text })} />`
    case 'brief':
      return waiting?.for === 'brief' && html`<p class="foot">${tab !== 'brief' && html`<a href=${appLink(id, 'brief')}>Read the brief</a>. `}You can change anything in it before you approve it.</p>`
    case 'look': {
      if (!look) return null
      const { directions } = look.proposal
      const name = directions[direction]?.name ?? ''
      // Studio gets only the words, so they have to say which look they're about.
      const about = (text: string) => (directions.some((each) => text.toLowerCase().includes(each.name.toLowerCase())) ? text : `${name}: ${text}`)
      return html`<${Composer} key="look" about=${`${id} look`} label=${`What should be different about ${name}`} placeholder="Softer colors, rounder corners, a new name" busy=${busy || waiting?.for !== 'look'} send=${(text: string) => act({ do: 'comment-look', text: about(text) })} />`
    }
    case 'building': case 'done':
      return html`<${Composer} key="change" about=${`${id} change`} label="Message Studio" placeholder=${step === 'done' ? 'Describe a new feature' : 'Ask for a change or a new feature'} busy=${busy} send=${(text: string) => act({ do: 'change', text })} />`
  }
}
