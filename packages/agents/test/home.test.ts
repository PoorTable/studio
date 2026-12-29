import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { closestSafe, createAgentHome, nodePaths, redact, studioHome } from '../src/home.ts'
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

test("opens Node's own folders, not the ones next to them", (t) => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-node-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const node = join(home, '.local', 'bin', 'node') // Next to it is ~/.local/share, with other programs' sign-ins.
  assert.deepEqual(nodePaths(node, home), [join(home, '.local', 'bin')])
  mkdirSync(join(home, '.local', 'lib', 'node_modules'), { recursive: true })
  assert.deepEqual(nodePaths(node, home), [join(home, '.local', 'bin'), join(home, '.local', 'lib', 'node_modules')])
  assert.deepEqual(nodePaths(join(home, 'node'), home), [join(home, 'node')])
})

test("an agent's folder that leads somewhere else is refused", async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'studio-links-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'private'))
  symlinkSync(join(root, 'private'), join(root, 'link'))
  symlinkSync(join(root, 'nowhere'), join(root, 'broken'))
  writeFileSync(join(root, 'file'), '')
  for (const name of ['link', 'broken', 'file']) {
    await assert.rejects(createAgentHome(join(root, name)), { name: 'SetupError', message: /isn't an ordinary folder/ })
    await assert.rejects(fakeJobs(t).job([], { agentHome: join(root, name) }), { name: 'SetupError' })
  }
  await createAgentHome(join(root, 'link', 'agents', 'fake')) // Only the last part has to be real.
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
