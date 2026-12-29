import { ActionError, Brief, type Action, type Settings, STAGES } from '@studio/project'
import type { Happening } from './events.ts'
import { isDone, isLookOpen } from './next.ts'
import type { AppRecord } from './record.ts'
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
      if (openCriteria(record.before, brief.data).length === 0) throw new ActionError('Nothing in this brief differs from what is built. Add or change a criterion first.')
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
    case 'change':
      if (!isDone(record)) throw new ActionError('Studio takes a change once this app is finished.')
      return { is: 'change-asked', text: text(action.text) }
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
  if (!Number.isInteger(limits.attempts) || limits.attempts < 1 || limits.attempts > 10) throw new ActionError('Attempts have to be a whole number from 1 to 10.')
  if (!STAGES.every((stage) => Array.isArray(models[stage]))) throw new ActionError('Every step needs a list of models.')
  return settings
}
