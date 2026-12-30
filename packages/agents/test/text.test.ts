import assert from 'node:assert/strict'
import { test } from 'node:test'
import { redact } from '../src/text.ts'
import { fakeJobs } from './fixture.ts'

test('hides whole secrets, also when one contains another', () => {
  assert.equal(redact('a sk-12345678-long b sk-12345678 c', ['sk-12345678', 'sk-12345678-long']), 'a [hidden] b [hidden] c')
})

test('leaves short values alone, because they also occur in normal words', () => {
  assert.equal(redact('true story', ['true', '']), 'true story')
})

test('keys never reach a result', async (t) => {
  const secret = 'sk-12345678'
  const r = await fakeJobs(t).job([{ say: 'bad key sk-123' }, { say: '45678' }, { ask: `/etc/${secret}` }, { fail: `${secret} rejected` }],
    { env: { KEY: secret }, secrets: [secret] })
  assert.doesNotMatch(JSON.stringify(r), /sk-12345678/)
  assert.match(r.detail, /\[hidden\]/)
  assert.match(r.text, /bad key \[hidden\]/)
  assert.ok(r.refusals.some(({ target }) => target === '/etc/[hidden]'))
})

test('a key cut in half by the length limit is hidden too', async (t) => {
  const secret = 'sk-12345678'
  const r = await fakeJobs(t).job([{ say: secret }, { say: 'a', times: 200_000 - 5 }], { secrets: [secret] })
  assert.equal(r.outcome, 'finished', r.detail)
  assert.doesNotMatch(r.text, /45678/)
})
