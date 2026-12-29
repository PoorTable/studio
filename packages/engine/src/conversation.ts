import { isNeverFailed, type Message } from '@studio/project'
import type { Event } from './events.ts'
import type { AppRecord } from './record.ts'
import { needsTests } from './rules.ts'

/** What an event adds to the conversation. `record` is the state before it. */
export function said(event: Event, record: AppRecord): Message[] {
  const user = (text: string): Message[] => [{ from: 'user', text, at: event.at }]
  const studio = (text: string): Message[] => [{ from: 'studio', text, at: event.at }]
  const title = 'task' in event ? `“${record.tasks.find(({ task }) => task.id === event.task)?.task.title ?? event.task}”` : ''

  switch (event.is) {
    case 'created': return user(event.idea)
    case 'change-asked': return user(event.text)
    case 'asked': return studio(event.question.question)
    case 'answered': return user(event.answer ?? 'You decide')
    case 'brief-written': return studio("Read the brief and approve it when it's right. Nothing gets built before that.")
    case 'look-commented': return user(event.text)
    case 'look-proposed': return studio(`Here are ${event.look.directions.length} looks on a real page of your app, so what you pick is what gets built.`)
    case 'look-approved': return studio(`“${record.look?.proposal.directions[event.direction]?.name}” is approved. From here, Studio builds without you.`)
    case 'planned': return studio(event.added.length === 1 ? 'This takes one part.' : `This takes ${event.added.length} parts, built one after the other.`)
    case 'verdict': return event.verdict.verdict === 'test-is-wrong' ? studio(`A test of ${title} didn't match the brief, so it gets written again.`) : []
    case 'dropped': return studio(`You changed the same files as ${title}, so Studio does that part again from your version.`)
    case 'task-done': return studio(built(event, record, title))
    case 'stuck': return studio(event.question)
    case 'helped': return user(event.answer)
    case 'works-already': return [...user('It works already'), ...studio(`Studio runs every check on ${title} now. The result will say that nobody has seen its tests fail.`)]
    case 'left-out': {
      const titles = record.tasks.filter(({ task }) => event.tasks.includes(task.id)).map(({ task }) => `“${task.title}”`)
      return [...user('Leave this out'), ...studio(`${listed(titles)} ${titles.length === 1 ? 'is' : 'are'} out of the brief. Studio goes on with the rest.`)]
    }
    case 'check-asked': return user('Check it again')
    case 'lesson-ended': return event.saved ? studio(`Studio learned something for next time: “${event.saved}”`) : []
    case 'adopted': return studio('You changed the project yourself. Studio goes on from your version.')
    case 'reported': return [
      ...(event.problem ? studio(`The report pages couldn't be written: ${event.problem}`) : []),
      ...studio(finished(record)),
    ]
    case 'held': return studio(event.detail)
    default: return []
  }
}

function built({ evidence }: Extract<Event, { is: 'task-done' }>, { brief, tasks }: AppRecord, title: string): string {
  if (evidence.neverFailed?.length) return `${title} passes every check. You said that some of it works already, so nobody has seen those tests fail.`
  const own = tasks.find(({ task }) => task.id === evidence.task)
  return own && !needsTests(brief!, own.task) ? `${title} is built. No test can judge it, so please look at it yourself.` : `${title} works. It passed every check.`
}

function finished({ brief, tasks }: AppRecord): string {
  const all = brief?.requirements.flatMap(({ criteria }) => criteria) ?? []
  const results = tasks.flatMap(({ evidence }) => evidence ?? [])
  const byHand = all.filter(({ test }) => test === 'by-hand')
  const works = all.filter(({ id, test }) => test === 'browser' && isNeverFailed(id, results))
  const items = (criteria: typeof all) => criteria.map(({ text }) => `- ${text}`).join('\n')
  return [
    byHand.length === 0 ? 'Every part is built and passed its checks.' : 'Every part is built. What a test can check passed.',
    ...(works.length > 0 ? [`These were never seen failing, because you said that they work already:\n${items(works)}`] : []),
    ...(byHand.length > 0 ? [`Nothing could test this, so please look at it yourself:\n${items(byHand)}`] : []),
  ].join(works.length > 0 ? '\n' : ' ')
}

function listed(words: string[]): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}
