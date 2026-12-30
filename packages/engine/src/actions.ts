import { ActionError, Brief, MOST_TRIES, type Action, type Settings, STAGES } from '@studio/project'
import type { Happening } from './events.ts'
import { leaving } from './leaving.ts'
import { isDone, isLookOpen } from './next.ts'
import { passingOf, type AppRecord } from './record.ts'
import { openCriteria } from './rules.ts'

const LONGEST_TEXT = 4000

/** What an action of the user means for the journal, or an `ActionError` when it doesn't fit. */
export function eventFor(record: AppRecord, action: Action): Happening {
  switch (action.do) {
    case 'answer':
      if (!record.questions.at(-1)?.open) throw new ActionError('There is no open question.')
      return { is: 'answered', answer: action.answer === null ? null : text(action.answer) }
    case 'approve-brief': {
      if (!record.written || record.briefApproved) throw new ActionError("There is no brief to approve now. To change a finished app, ask for a change.")
      const brief = Brief.safeParse(action.brief)
      if (!brief.success) throw new ActionError(`This brief can't be used: ${brief.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ')}`)
      if (!record.cutShort && openCriteria(record.before, brief.data).length === 0) throw new ActionError('Nothing in this brief differs from what is built. Add or change a criterion first.')
      return { is: 'brief-approved', brief: brief.data }
    }
    case 'comment-look':
      assertChoosing(record)
      return { is: 'look-commented', text: text(action.text) }
    case 'approve-look':
      assertChoosing(record)
      if (!record.look!.proposal.directions[action.direction]) throw new ActionError("This look doesn't exist.")
      return { is: 'look-approved', direction: action.direction }
    case 'help': {
      const stuck = record.tasks.find((task) => task.stuck)
      if (!stuck) throw new ActionError('There is no open question about a part.')
      return { is: 'helped', task: stuck.task.id, answer: text(action.answer) }
    }
    case 'leave-out': {
      if (!record.tasks.some(({ task, stuck }) => stuck && task.id === action.task)) throw new ActionError("This part isn't stuck, so it can't be left out.")
      const left = leaving(record, action.task)
      if (!left) throw new ActionError('Nothing would be left of this app without this part. Change the brief instead.')
      return { is: 'left-out', task: action.task, tasks: left.tasks.map(({ task }) => task.id), brief: left.brief }
    }
    case 'works-already': {
      const passing = passingOf(record.tasks.find(({ task }) => task.id === action.task))
      if (!passing) throw new ActionError("Whether this part works already isn't open.")
      return { is: 'works-already', task: action.task, criteria: passing }
    }
    case 'change':
      if (!isDone(record) && !record.tasks.some(({ stuck }) => stuck)) throw new ActionError('Studio takes a change once this app is finished, or when a part is stuck.')
      return { is: 'change-asked', text: text(action.text) }
    case 'check':
      if (!isDone(record)) throw new ActionError('Only a finished app can be checked again.')
      return { is: 'check-asked' }
    case 'pause':
      if (record.paused) throw new ActionError('This app is paused already.')
      if (isDone(record)) throw new ActionError('This app is finished, so there is nothing to pause.')
      return { is: 'paused' }
    case 'continue':
      if (!record.paused && !record.hold) throw new ActionError("This app isn't paused.")
      return { is: 'continued' }
    case 'settings':
      return { is: 'settings', settings: usable(action.settings) }
    default:
      throw new ActionError("Studio doesn't know this action.")
  }
}

function assertChoosing(record: AppRecord): void {
  if (!isLookOpen(record) || record.look!.approved !== null || record.comments.length > 0) throw new ActionError('There is no look to choose now.')
}

export function text(given: string): string {
  const trimmed = typeof given === 'string' ? given.trim() : ''
  if (trimmed === '') throw new ActionError('Write something first.')
  if (trimmed.length > LONGEST_TEXT) throw new ActionError(`This is too long. ${LONGEST_TEXT} characters are the most.`)
  return trimmed
}

export function usable(settings: Settings): Settings {
  const { limits, models } = settings
  const isLimit = (limit: number | null) => limit === null || (Number.isFinite(limit) && limit > 0)
  if (!isLimit(limits.costUsd) || !isLimit(limits.minutes)) throw new ActionError('A limit has to be more than zero, or empty for none.')
  if (!Number.isInteger(limits.attempts) || limits.attempts < 1 || limits.attempts > MOST_TRIES) throw new ActionError(`Attempts have to be a whole number from 1 to ${MOST_TRIES}.`)
  if (!STAGES.every((stage) => Array.isArray(models[stage]))) throw new ActionError('Every step needs a list of models.')
  return settings
}
