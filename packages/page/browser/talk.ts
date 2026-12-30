// The left side of an app: what was said, what Studio needs, and where the user can say more.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Act } from './app.ts'
import { html } from './html.ts'
import { Directions } from './look.ts'
import { Composer, Doing, LongSaid, Said } from './pieces.ts'
import { Parts } from './parts.ts'
import { appLink, modelsLink, setupLink, type Tab } from './route.ts'
import { Outcome } from './tests.ts'
import type { Message, PageApp, Waiting } from './types.ts'
import { CHANGED, count, ended, list, partsOf, TOPICS } from './words.ts'

type Question = Extract<Waiting, { for: 'answer' }>
type Help = Extract<Waiting, { for: 'help' }>
type Stop = Extract<Waiting, { for: 'sign-in' | 'limit' | 'no-cost' | 'problem' }>
/** What the user is doing with the question about a stuck part, besides picking an answer. */
type Way = 'own' | 'leave' | 'change' | null

export function Talk({ app, tab, act, busy, direction, choose }: { app: PageApp; tab: Tab; act: Act; busy: boolean; direction: number; choose(direction: number): void }) {
  const { waiting, step } = app
  const paused = !app.running && waiting === null && step !== 'done'
  const inParts = step === 'building' && app.tasks.length > 0
  const [picked, setPicked] = useState<{ question: string; way: Way } | null>(null)
  const way = waiting?.for !== 'help' ? null : picked?.question === waiting.question ? picked.way : waiting.choices.length === 0 ? 'own' : null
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
        ${step === 'done' && html`<${Outcome} app=${app} act=${act} busy=${busy} />`}
        ${waiting?.for === 'answer' && html`<${QuestionCard} key=${waiting.number} waiting=${waiting} act=${act} busy=${busy} />`}
        ${paused && !inParts && html`<${PausedCard} act=${act} busy=${busy} />`}
        ${!early && now}
      </div>
      ${waiting?.for === 'help' && html`<${HelpCard} key=${waiting.question} app=${app} waiting=${waiting} act=${act} busy=${busy} way=${way} go=${(way: Way) => setPicked({ question: waiting.question, way })} />`}
      ${waiting && 'detail' in waiting && html`<${StopCard} id=${app.id} waiting=${waiting} act=${act} busy=${busy} />`}
      ${waiting?.for !== 'help' && html`<${Say} app=${app} act=${act} busy=${busy} direction=${direction} tab=${tab} />`}
      <p class="hidden" role="status">${newsOf(app)}</p>
    </section>`
}

/** What a screen reader says when something changes. */
function newsOf({ waiting, doing, step, tasks, changed }: PageApp): string {
  switch (waiting?.for) {
    case 'answer': case 'help': return `Studio asks: ${waiting.question}`
    case 'brief': return 'The brief is ready for you to approve.'
    case 'look': return 'The looks are ready for you to approve.'
    case 'sign-in': case 'limit': case 'no-cost': case 'problem': return waiting.detail
    default: return step === 'done' ? changed ? `${CHANGED}.` : `${ended(partsOf(tasks))}.` : (doing ?? '')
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

/** A question about a stuck part. Whatever the answer, there's always a way to go on without that part. */
function HelpCard({ app, waiting, act, busy, way, go }: { app: PageApp; waiting: Help; act: Act; busy: boolean; way: Way; go(way: Way): void }) {
  const { task, question, choices, leaveOut, worksAlready } = waiting
  const ways = { leave: useRef<HTMLButtonElement>(null), change: useRef<HTMLButtonElement>(null) }
  const from = useRef(way)
  useEffect(() => {
    // Whoever turns back is where they were before.
    if (from.current === 'leave' || from.current === 'change') ways[from.current].current?.focus()
    from.current = way
  }, [way])
  const back = () => go(choices.length === 0 ? 'own' : null)
  if (way === 'change') return html`<${ChangeBrief} id=${app.id} act=${act} busy=${busy} back=${back} />`
  if (way === 'leave' && leaveOut) return html`<${LeaveOut} leaveOut=${leaveOut} act=${() => act({ do: 'leave-out', task })} busy=${busy} back=${back} />`
  const answer = (text: string) => act({ do: 'help', answer: text })
  return html`
    <div class="card ask">
      <${LongSaid} as="h2">${question}<//>
      ${worksAlready.length > 0 && html`
        <div>What they test:<ul>${worksAlready.map((text) => html`<${Said} as="li">${text}<//>`)}</ul></div>
        <span>If it works, Studio runs every check now. The result will say that nobody has seen these tests fail.</span>`}
      ${(choices.length > 0 || worksAlready.length > 0) && html`<div class="buttons">
        ${worksAlready.length > 0 && html`<button type="button" class="dark" aria-disabled=${busy} onClick=${() => busy || act({ do: 'works-already', task })}>It works already</button>`}
        ${choices.map((choice, n) => html`<button type="button" class=${n === 0 && worksAlready.length === 0 ? 'dark' : 'light'} aria-disabled=${busy} onClick=${() => busy || answer(choice)}><${Said}>${choice}<//></button>`)}
      </div>`}
      ${way === 'own' && html`<${Composer} about=${`${app.id} help ${question}`} label="Your own answer" placeholder="Answer in your own words" busy=${busy} send=${answer} focus=${choices.length > 0} />`}
      <div class="buttons">
        ${way !== 'own' && html`<button type="button" class="link" onClick=${() => go('own')}>${choices.length > 0 ? 'Something else' : 'Answer in your own words'}</button>`}
        <button type="button" class="link" ref=${ways.change} onClick=${() => go('change')}>Change the brief</button>
        ${leaveOut && html`<button type="button" class="link" ref=${ways.leave} onClick=${() => go('leave')}>Leave this out</button>`}
      </div>
      ${!leaveOut && html`<span>Nothing would be left of your app without this part, so it can't be left out. You can change the brief instead.</span>`}
      ${app.running && html`<span>The rest carries on.</span>`}
    </div>`
}

function ChangeBrief({ id, act, busy, back }: { id: string; act: Act; busy: boolean; back(): void }) {
  return html`
    <div class="card ask">
      <h2>What should be different in the brief?</h2>
      <${Composer} about=${`${id} change`} label="What should be different in the brief" placeholder="Drop, change or add something" busy=${busy} send=${(text: string) => act({ do: 'change', text })} focus />
      <span>Studio writes the brief again, and you approve it before anything else gets built. Finished parts are kept.</span>
      <div class="buttons"><button type="button" class="light" onClick=${back}>Leave the brief as it is</button></div>
    </div>`
}

/** Says all that goes before the user agrees. */
function LeaveOut({ leaveOut: { criteria, parts }, act, busy, back }: { leaveOut: NonNullable<Help['leaveOut']>; act(): void; busy: boolean; back(): void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus({ preventScroll: true }), [])
  return html`
    <div class="card ask">
      <h2 ref=${heading} tabindex="-1">Leave this out?</h2>
      ${parts.length > 0 && html`<p>${parts.length === 1 ? 'Another part needs it and goes too' : `${parts.length} other parts need it and go too`}: <${Said}>${list(parts.map((each) => `"${each}"`))}<//>.</p>`}
      ${criteria.length > 0 && html`<div>${criteria.length === 1 ? 'This goes' : `These ${count(criteria.length, 'point')} go`} out of your brief:<ul>${criteria.map((text) => html`<${Said} as="li">${text}<//>`)}</ul></div>`}
      <span>Studio then goes on with the rest. You can ask for it again later.</span>
      <div class="buttons">
        <button type="button" class="dark" aria-disabled=${busy} onClick=${() => busy || act()}>Leave it out</button>
        <button type="button" class="light" onClick=${back}>Keep it</button>
      </div>
    </div>`
}

const STOPS = {
  'sign-in': { title: 'You need to sign in', next: 'I\'ve done that' },
  'limit': { title: 'Reached a limit you set', next: 'Go on' },
  'no-cost': { title: 'Your cost limit can\'t work', next: 'Go on without it' },
  'problem': { title: 'I had to stop', next: 'Try again' },
}

function StopCard({ id, waiting, act, busy }: { id: string; waiting: Stop; act: Act; busy: boolean }) {
  const { title, next } = STOPS[waiting.for]
  const go = html`<button type="button" class=${waiting.for === 'problem' ? 'dark' : 'light'} aria-disabled=${busy} onClick=${() => busy || act({ do: 'continue' })}>${next}</button>`
  return html`
    <div class="card ask">
      <h2>${title}</h2>
      <${LongSaid} as="p">${waiting.detail}<//>
      <div class="buttons">
        ${waiting.for === 'limit' && html`<a class="button dark" href=${modelsLink(id)}>Change the limits</a>`}
        ${waiting.for === 'no-cost' && html`<a class="button dark" href=${modelsLink(id)}>Choose another model</a>`}
        ${waiting.for === 'sign-in' && html`<a class="button dark" href=${setupLink()}>Go to Models</a>`}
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
