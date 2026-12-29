import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { test } from 'node:test'
import { noting, patient, takeNotes } from '../inside/trial.ts'

test('errors in the code of a page count, and what every site has now and then does not', async () => {
  // Not imported in the usual way, because its types are Playwright's, which only projects have.
  const { errorsOf } = await import(join(import.meta.dirname, '../inside/page-errors.ts')) as { errorsOf(page: unknown): Set<string> }
  const context = new EventEmitter()
  const found = errorsOf({ context: () => context })
  const says = (text: string, type = 'error') => context.emit('console', { type: () => type, text: () => text })
  for (const harmless of [
    'Failed to load resource: the server responded with a status of 404 (Not Found)', 'TypeError: Failed to fetch\n    at prefetch', 'AbortError: The user aborted a request.',
    'Error: Connection closed.', 'ResizeObserver loop completed with undelivered notifications.', 'The width of the picture is unusual.',
  ]) says(harmless)
  says('Error: only a warning', 'warning')
  assert.deepEqual([...found], [])
  says('TypeError: x is null\n    at page.js:1')
  says('Error: Minified React error #418; visit https://react.dev/errors/418')
  context.emit('weberror', { error: () => new RangeError('too much') })
  context.emit('weberror', { error: () => new RangeError('too much') })
  assert.deepEqual([...found].map((each) => each.slice(0, 40)), ['TypeError: x is null', 'The server and the browser made differen', 'RangeError: too much'])
})

test('a trial run goes on after every failure and notes what was true', async () => {
  class Locator {
    readonly text: string
    constructor(text: string) { this.text = text }
    getByText(text: string) { return new Locator(text) }
    filter({ has }: { has: Locator }) {
      assert.ok(has instanceof Locator && Object.getPrototypeOf(has) === Locator.prototype, 'Playwright gets its own objects')
      return has
    }
    async click() { throw new Error('Timeout') }
    async textContent() { return this.text }
  }
  const seen: unknown[] = []
  const matchersOf = (value: unknown) => ({
    async toBeVisible() {
      assert.equal(Object.getPrototypeOf(value), Locator.prototype)
      seen.push((value as Locator).text)
      if ((value as Locator).text !== 'there') throw new Error('not visible')
    },
    toBe(wanted: unknown) { assert.equal(value, wanted) },
  })
  const expect = noting(Object.assign((value: unknown) => ({ ...matchersOf(value), not: matchersOf(value) }), { soft: matchersOf }))
  const page = patient(new Locator('page'))
  takeNotes()
  await page.getByText('there').click()
  await expect(page.filter({ has: page.getByText('there') })).toBeVisible()
  await expect(page.getByText('gone')).toBeVisible()
  await expect.soft(page.getByText('soft')).toBeVisible()
  expect(await page.getByText('there').textContent()).toBe('there')
  assert.deepEqual(seen, ['there', 'gone', 'soft'])
  // Only lines of acceptance tests are noted, and this file isn't one.
  assert.deepEqual(takeNotes(), [])
})
