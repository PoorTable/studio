import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGAIN, statusPage } from '../src/status-page.ts'

test('says what is going on, and shows whatever an error holds as text', () => {
  const page = statusPage({ title: 'Studio stopped', text: 'It said:\n<script>alert(1)</script> & "more"', button: 'Start it again', isBusy: false })
  assert.match(page, /<h1>Studio stopped<\/h1>/)
  assert.ok(page.includes('&#60;script&#62;alert(1)'))
  assert.doesNotMatch(page, /<script/)
  assert.ok(page.includes(`<a class="button" href="${AGAIN}">Start it again</a>`))
  assert.doesNotMatch(statusPage({ title: 'Opening Studio' }), /class="button"/)
})
