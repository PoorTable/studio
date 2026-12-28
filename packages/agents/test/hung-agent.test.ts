import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeJobs } from './fixture.ts'

test('a hung agent is stopped', async (t) => {
  const r = await fakeJobs(t).job([{ hang: true }], { timeLimitMs: 500 })
  assert.equal(r.outcome, 'timed-out')
  assert.ok(r.ms < 12_000)
})
