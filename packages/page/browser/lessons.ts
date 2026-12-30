import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { tell, type Overview, useLessons } from './connection.ts'
import { html } from './html.ts'
import { Heading, Said } from './pieces.ts'
import type { Lesson } from './types.ts'
import { CHECKS, count } from './words.ts'

const JOBS: Record<Lesson['job'], string> = {
  questions: 'asking questions', brief: 'writing a brief', look: 'making a look', plan: 'planning', tests: 'writing tests', build: 'building', lesson: 'writing a lesson', dispute: 'settling a dispute',
}

export function LessonsScreen({ home }: { home: Overview }) {
  const { value, problem, reload } = useLessons()
  return html`
    <main id="work" class="lessons">
      <div class="heading wide"><${Heading} class="title">Lessons<//>${value && value.lessons.length > 0 && html`<span class="muted">${count(value.lessons.length, 'lesson')}</span>`}</div>
      <p class="lead">When a part fails a check and then passes, Studio writes down what fixed it. It gives the lessons that fit to later jobs, as hints. The checks stay the same.</p>
      ${(problem ?? value?.problem) && html`<div class="card ask tight" role="status"><h2>Lessons aren't used right now</h2><${Said} as="p">${problem ?? value?.problem}<//><span>Everything else works as usual.</span></div>`}
      ${!value && !problem && html`<p class="muted" role="status">Reading the lessons</p>`}
      ${value && value.lessons.length === 0 && html`<section class="box nothing"><h2>No lessons yet</h2><p class="muted">The first one comes when a part fails a check and a later try gets it right.</p></section>`}
      <ul class="lesson-list">
        ${value?.lessons.map((lesson) => html`<li key=${lesson.id}><${Entry} lesson=${lesson} app=${nameOf(lesson, home)} reload=${reload} /></li>`)}
      </ul>
    </main>`
}

function nameOf({ app }: Lesson, home: Overview): string {
  if (app === null) return 'Written by you'
  return `From ${home.apps.find(({ id }) => id === app)?.name ?? app}`
}

function Entry({ lesson, app, reload }: { lesson: Lesson; app: string; reload(): Promise<void> }) {
  const [mode, setMode] = useState<'read' | 'edit' | 'delete'>('read')
  const [draft, setDraft] = useState({ title: lesson.title, text: lesson.text })
  const [problem, setProblem] = useState<string | null>(null)
  const buttons = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLInputElement>(null)
  useEffect(() => { if (mode === 'edit') title.current?.focus() }, [mode])
  const address = `/api/lessons/${encodeURIComponent(lesson.id)}`

  const close = () => {
    setMode('read')
    setProblem(null)
    setTimeout(() => buttons.current?.querySelector('button')?.focus())
  }
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work()
      await reload()
      close()
    } catch (error) {
      setProblem((error as Error).message)
    }
  }
  const remove = () => run(async () => {
    await tell('DELETE', address)
    document.querySelector('h1')?.focus()
  })
  const save = (event: Event) => {
    event.preventDefault()
    void run(() => tell('PUT', address, { title: draft.title.trim(), text: draft.text.trim() }))
  }
  const start = () => {
    setDraft({ title: lesson.title, text: lesson.text })
    setMode('edit')
  }

  if (mode === 'edit') {
    return html`
      <form class="box lesson" onSubmit=${save}>
        <label class="field"><span>Title</span><input ref=${title} type="text" required maxlength="200" value=${draft.title} onInput=${(event: TargetedEvent<HTMLInputElement>) => setDraft({ ...draft, title: event.currentTarget.value })} /></label>
        <label class="field"><span>What helps, and when</span><textarea rows="5" required maxlength="4000" value=${draft.text} onInput=${(event: TargetedEvent<HTMLTextAreaElement>) => setDraft({ ...draft, text: event.currentTarget.value })} /></label>
        ${problem && html`<${Said} as="p" class="warn"><span role="alert">${problem}</span><//>`}
        <div class="buttons"><button type="submit" class="dark">Save</button><button type="button" class="outline" onClick=${close}>Cancel</button><span class="muted">At most 200 words.</span></div>
      </form>`
  }
  const libraries = Object.entries(lesson.libraries).map(([name, major]) => `${name} ${major}`)
  return html`
    <article class="box lesson">
      <${Said} as="h2">${lesson.title}<//>
      <${Said} as="p">${lesson.text}<//>
      <p class="muted"><${Said}>${app}<//>, while ${JOBS[lesson.job]}${lesson.check && html`, after "${CHECKS[lesson.check]}" didn't pass`}.${libraries.length > 0 && html` For <${Said}>${libraries.join(', ')}<//>.`}</p>
      <div class="heading">
        <span>${lesson.given === 0 ? 'Not given to a job yet' : `Given ${count(lesson.given, 'time')}, and ${lesson.passed} of those passed`}</span>
        <div class="buttons" ref=${buttons}>
          ${mode === 'delete' ? html`
            <span role="alert">Delete it for good?</span>
            <button type="button" class="danger" onClick=${remove}>Delete</button>
            <button type="button" class="outline" onClick=${close}>Keep it</button>` : html`
            <button type="button" class="outline" aria-label=${`Edit "${lesson.title}"`} onClick=${start}>Edit</button>
            <button type="button" class="outline" aria-label=${`Delete "${lesson.title}"`} onClick=${() => setMode('delete')}>Delete</button>`}
        </div>
      </div>
      ${problem && html`<${Said} as="p" class="warn"><span role="alert">${problem}</span><//>`}
    </article>`
}
