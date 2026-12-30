import { useEffect, useRef } from 'preact/hooks'
import type { Act } from './app.ts'
import { html } from './html.ts'
import { Icon, Said } from './pieces.ts'
import type { PageApp, TaskState } from './types.ts'
import { count } from './words.ts'

/** The parts of the website, as they get built. */
export function Parts({ app, paused, act, busy }: { app: PageApp; paused: boolean; act: Act; busy: boolean }) {
  const { tasks, settings } = app
  const done = tasks.filter(({ status }) => status === 'done').length
  const next = tasks.find(({ status }) => status === 'waiting')
  const asked = app.waiting?.for === 'help' ? app.waiting.task : null
  const button = paused ? { label: 'Resume', action: { do: 'continue' } as const } : app.running ? { label: 'Pause', action: { do: 'pause' } as const } : null
  const list = useRef<HTMLUListElement>(null)
  const active = tasks.find(({ status }) => ['testing', 'building', 'checking'].includes(status))?.id ?? asked
  useEffect(() => {
    // With many parts, the one that's being built stays in view. On a phone, this would move the whole page.
    if (matchMedia('(min-width: 930px)').matches) list.current?.querySelector('.busy, .asked')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return html`
    <div class="card parts">
      <div class="row">
        <h2>${paused ? `Paused, ${done} of ${tasks.length} done` : `${done} of ${count(tasks.length, 'part')} done`}</h2>
        ${button && html`<button type="button" class="outline" aria-disabled=${busy} onClick=${() => busy || act(button.action)}>${button.label}</button>`}
      </div>
      <ul ref=${list}>
        ${tasks.map((task) => {
          const { kind, note } = stateOf(task, { asked: task.id === asked, next: task === next && app.running, paused: !app.running, attempts: settings.limits.attempts })
          return html`
            <li key=${task.id} class=${kind}>
              <span class="bullet" aria-hidden="true">${kind === 'finished' && html`<${Icon} name="tick" size=${14} />`}</span>
              <span><${Said} as="strong">${task.title}<//>${note ? html`<span>${note}</span>` : kind === 'finished' && html`<span class="hidden">Done</span>`}</span>
            </li>`
        })}
      </ul>
    </div>`
}

function stateOf({ status, attempt, evidence }: TaskState, now: { asked: boolean; next: boolean; paused: boolean; attempts: number }): { kind: string; note: string } {
  if (now.asked) return { kind: 'asked', note: 'Needs your answer' }
  const again = attempt > 1 ? `, try ${attempt}${attempt <= now.attempts ? ` of ${now.attempts}` : ''}` : ''
  switch (status) {
    case 'done': return { kind: 'finished', note: evidence?.neverFailed?.length ? 'Some tests never seen failing' : '' }
    case 'stuck': return { kind: 'asked', note: 'Stuck' }
    case 'waiting': return { kind: 'later', note: now.next ? 'Up next' : '' }
    default: return { kind: 'busy', note: now.paused ? 'Paused' : { testing: 'Writing its tests', building: `Building${again}`, checking: 'Running checks' }[status] }
  }
}
