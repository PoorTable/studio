import { expect, test } from 'vitest'
import { daysDone, insertHabit, listHabits, markDone, removeHabit } from './habits'

test('a habit is done for today until it is unticked', () => {
  expect(insertHabit('Read')).toBe(true)
  expect(insertHabit('Read')).toBe(false)
  const [{ id } = { id: 0 }] = listHabits()
  markDone(id, true)
  markDone(id, true)
  expect(listHabits()).toEqual([{ id, name: 'Read', isDone: true }])
  expect(daysDone('2000-01-01')).toBe(1)
  markDone(id, false)
  expect(listHabits()).toEqual([{ id, name: 'Read', isDone: false }])
})

test('the days of a habit go with it', () => {
  const [{ id } = { id: 0 }] = listHabits()
  markDone(id, true)
  removeHabit(id)
  expect(daysDone('2000-01-01')).toBe(0)
})
