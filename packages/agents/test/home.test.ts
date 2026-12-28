import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { closestSafe, redact, studioHome } from '../src/home.ts'
import { fakeJobs } from './fixture.ts'

test('keeps its files in ~/.studio, or where STUDIO_HOME says', (t) => {
  const before = process.env.STUDIO_HOME
  t.after(() => { if (before === undefined) delete process.env.STUDIO_HOME; else process.env.STUDIO_HOME = before })
  delete process.env.STUDIO_HOME
  assert.equal(studioHome(), join(homedir(), '.studio'))
  process.env.STUDIO_HOME = '/elsewhere'
  assert.equal(studioHome(), '/elsewhere')
})

test('hides whole secrets, also when one contains another', () => {
  assert.equal(redact('a sk-12345678-long b sk-12345678 c', ['sk-12345678', 'sk-12345678-long']), 'a [hidden] b [hidden] c')
})

test('leaves short values alone, because they also occur in normal words', () => {
  assert.equal(redact('true story', ['true', '']), 'true story')
})

test('picks the widest folder that does not hold the home folder', () => {
  assert.equal(closestSafe(['/Users/a', '/Users/a/bin', '/Users/a/bin/node'], '/Users/a'), '/Users/a/bin')
  assert.equal(closestSafe(['/', '/Users', '/Users/a/node'], '/Users/a'), '/Users/a/node')
  assert.equal(closestSafe(['/opt/node', '/opt/node/bin'], '/Users/a'), '/opt/node')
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
  const r = await fakeJobs(t).job([{ say: `${secret}${'a'.repeat(200_000 - 5)}` }], { secrets: [secret] })
  assert.equal(r.outcome, 'finished', r.detail)
  assert.doesNotMatch(r.text, /45678/)
})

test("the agent's folder is created for the user only", async (t) => {
  const { agentHome, job } = fakeJobs(t)
  const fresh = join(agentHome, 'agents', 'fake')
  assert.equal((await job([], { agentHome: fresh })).outcome, 'finished')
  assert.equal(statSync(fresh).mode & 0o777, 0o700)
})
