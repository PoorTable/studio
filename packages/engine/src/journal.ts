import { closeSync, constants, fdatasyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Event } from './events.ts'

export interface Journal {
  /** Everything up to the moment it was opened. */
  events: Event[]
  /** Returns once the events are on the disk, so what follows can rely on them. */
  append(events: Event[]): void
  close(): void
}

/** The journal can't be used. The message is for the user. */
export class JournalError extends Error {
  override readonly name = 'JournalError'
}

/** One event per line. Only the end of the last line shows that it was written completely. */
export function openJournal(file: string): Journal {
  let handle: number
  let content: Buffer
  try {
    mkdirSync(dirname(file), { recursive: true })
    handle = openSync(file, constants.O_RDWR | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW, 0o600)
    content = readFileSync(handle)
  } catch (error) {
    throw new JournalError(`Studio can't open ${file}: ${(error as Error).message}`)
  }
  const complete = content.subarray(0, content.lastIndexOf('\n') + 1)
  let events: Event[]
  try {
    events = parseLines(complete.toString('utf8'), file)
  } catch (error) {
    closeSync(handle)
    throw error
  }
  if (complete.length < content.length) ftruncateSync(handle, complete.length)
  return {
    events,
    append(added) {
      writeFileSync(handle, added.map((event) => `${JSON.stringify(event)}\n`).join(''))
      fdatasyncSync(handle)
    },
    close: () => closeSync(handle),
  }
}

function parseLines(text: string, file: string): Event[] {
  return text.split('\n').slice(0, -1).map((line, index) => {
    try {
      const event = JSON.parse(line)
      if (typeof event?.is === 'string') return event
    } catch {
      // Reported below.
    }
    throw new JournalError(`${file} is damaged in line ${index + 1}, so Studio can't tell what is finished. Restore the file, or delete the lines from there on to go back to that point.`)
  })
}
