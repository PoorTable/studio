import { change, row, rows } from '@/database'

export interface Habit {
  id: number
  name: string
  isDone: boolean
}

export const today = () => new Date().toISOString().slice(0, 10)

export function listHabits(): Habit[] {
  return rows<{ id: number; name: string; done: number }>(
    `SELECT id, name, EXISTS (SELECT 1 FROM done_days WHERE habit = id AND day = ?) AS done
     FROM habits ORDER BY name`, today(),
  ).map(({ done, ...habit }) => ({ ...habit, isDone: done === 1 }))
}

export function findHabit(id: number): { id: number; name: string } | undefined {
  return row('SELECT id, name FROM habits WHERE id = ?', id)
}

export function daysDone(since: string): number {
  return row<{ days: number }>('SELECT count(*) AS days FROM done_days WHERE day >= ?', since)!.days
}

/** Returns false when there's a habit with this name already. */
export function insertHabit(name: string): boolean {
  return change('INSERT INTO habits (name) VALUES (?) ON CONFLICT DO NOTHING', name).changed === 1
}

export function removeHabit(id: number): void {
  change('DELETE FROM habits WHERE id = ?', id)
}

export function markDone(id: number, isDone: boolean): void {
  if (isDone) change('INSERT INTO done_days (habit, day) VALUES (?, ?) ON CONFLICT DO NOTHING', id, today())
  else change('DELETE FROM done_days WHERE habit = ? AND day = ?', id, today())
}
