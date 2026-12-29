import type { Message } from '@studio/project'
import type { Event } from './events.ts'
import type { AppRecord } from './record.ts'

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
    case 'task-done': return studio(`${title} works. It passed every check.`)
    case 'stuck': return studio(event.question)
    case 'helped': return user(event.answer)
    case 'lesson-ended': return event.saved ? studio(`Studio learned something for next time: “${event.saved}”`) : []
    case 'adopted': return studio('You changed the project yourself. Studio goes on from your version.')
    case 'reported': return [
      ...(event.problem ? studio(`The report pages couldn't be written: ${event.problem}`) : []),
      ...studio(`Every part is built and passed its checks.${byHand(record)}`),
    ]
    case 'held': return studio(event.detail)
    default: return []
  }
}

function byHand({ brief }: AppRecord): string {
  const open = brief?.requirements.flatMap(({ criteria }) => criteria).filter(({ test }) => test === 'by-hand') ?? []
  return open.length === 0 ? '' : ` Nothing could test this, so please look at it yourself:\n${open.map(({ text }) => `- ${text}`).join('\n')}`
}
