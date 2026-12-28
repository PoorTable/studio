import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Outcome } from '../src/index.ts'
import type { Step } from './fake-agent.ts'
import { fakeJobs } from './fixture.ts'

const jobFolders = () => readdirSync(tmpdir()).filter((name) => name.startsWith('studio-job-'))
const foldersBefore = jobFolders()
after(() => assert.deepEqual(jobFolders(), foldersBefore, 'a temporary folder was left behind'))

test('returns what the agent said and did', async (t) => {
  const { copy, job } = fakeJobs(t)
  const r = await job([{ run: ['sh', '-c', 'echo hi > made.txt'] }, { say: 'do' }, { say: 'ne' }, { cost: 0.012 }])
  assert.equal(r.outcome, 'finished', r.detail)
  assert.equal(r.text, 'done')
  assert.equal(r.costUsd, 0.012)
  assert.ok(existsSync(join(copy, 'made.txt')))
})

test('cost is null when the agent reports none', async (t) => {
  assert.equal((await fakeJobs(t).job([{ say: 'x' }])).costUsd, null)
})

const endings: [Step[], Outcome, RegExp][] = [
  [[{ needSignIn: true }], 'needs-sign-in', /sign in/i],
  [[{ fail: 'insufficient balance' }], 'agent-error', /insufficient balance/],
  [[{ exit: 3 }], 'crashed', /code 3[^]*something broke/],
  [[{ stop: 'max_tokens' }], 'stopped-early', /max_tokens/],
]
for (const [script, outcome, detail] of endings) {
  test(`reports ${outcome}`, async (t) => {
    const r = await fakeJobs(t).job(script)
    assert.equal(r.outcome, outcome, r.detail)
    assert.match(r.detail, detail)
  })
}

test('an aborted job is stopped at once when the agent cooperates', async (t) => {
  const r = await fakeJobs(t).job([{ say: 'started' }, { waitForCancel: true }], { signal: AbortSignal.timeout(1000) })
  assert.equal(r.outcome, 'cancelled')
  assert.equal(r.text, 'started')
  assert.ok(r.ms < 4_000, `took ${r.ms} ms`)
})

test('a job aborted beforehand never starts', async (t) => {
  const { copy, job } = fakeJobs(t)
  const r = await job([{ run: ['touch', 'made.txt'] }], { signal: AbortSignal.abort() })
  assert.equal(r.outcome, 'cancelled')
  assert.ok(!existsSync(join(copy, 'made.txt')))
})

test('a command that is not installed is a crash, not an exception', async (t) => {
  assert.equal((await fakeJobs(t).job([], { command: ['no-such-agent'] })).outcome, 'crashed')
})

test('a program that is no agent is a crash, not a wait', async (t) => {
  const r = await fakeJobs(t).job([], { command: ['sh', '-c', 'exec >&-; sleep 60'] })
  assert.equal(r.outcome, 'crashed')
  assert.ok(r.ms < 12_000)
})

test('other output on the same channel does no harm', async (t) => {
  const r = await fakeJobs(t).job([{ noise: 'Update available!' }, { say: 'done' }])
  assert.equal(r.outcome, 'finished', r.detail)
  assert.equal(r.text, 'done')
})

test('picks the model, or says which ones exist', async (t) => {
  const { job } = fakeJobs(t)
  assert.equal((await job([{ say: '$MODEL' }], { agentModel: 'fake/large' })).text, 'fake/large')
  const r = await job([], { agentModel: 'fake/huge' })
  assert.equal(r.outcome, 'model-not-offered')
  assert.match(r.detail, /fake\/small, fake\/large/)
  assert.ok(r.ms < 4_000, `took ${r.ms} ms`)
})

test('an agent that lies about writing outside changes nothing', async (t) => {
  const { outside, job } = fakeJobs(t)
  const r = await job([{ run: ['touch', join(outside, 'x')] }, { say: 'done' }])
  assert.equal(r.outcome, 'finished', r.detail)
  assert.ok(!existsSync(join(outside, 'x')))
})

test('permission inside is given, outside is refused and recorded', async (t) => {
  const { copy, job } = fakeJobs(t)
  assert.equal((await job([{ ask: join(copy, 'a.txt') }])).text, 'allowed')
  const r = await job([{ ask: '/etc/hosts' }])
  assert.equal(r.text, 'denied')
  assert.ok(r.refusals.some((x) => x.kind === 'permission' && x.target === '/etc/hosts'))
})

test('very long answers keep only the last 200,000 characters', async (t) => {
  const r = await fakeJobs(t).job([{ say: 'a'.repeat(150_000) }, { say: 'b'.repeat(150_000) }])
  assert.equal(r.text.length, 200_000)
  assert.ok(r.text.endsWith('b') && r.text.startsWith('a'))
})
