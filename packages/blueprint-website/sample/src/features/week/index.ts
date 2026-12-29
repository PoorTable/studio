import { daysDone } from '@/features/habits'

const DAY = 24 * 60 * 60 * 1000

export function weekInWords(): string {
  const count = daysDone(new Date(Date.now() - 6 * DAY).toISOString().slice(0, 10))
  return count === 0 ? 'Nothing ticked in the last seven days.' : `Ticked ${count} ${count === 1 ? 'time' : 'times'} in the last seven days.`
}
