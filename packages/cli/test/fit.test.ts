import type { Launch } from '@studio/agents'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Step } from '../../agents/test/fake-agent.ts'
import { FAKE_AGENT } from '../../agents/test/fixture.ts'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { loadedContext, runFit } from '../src/index.ts'

ownTempFolder()

const sh = (command: string): Step => ({ run: ['sh', '-c', command] })
const BRIEF = JSON.stringify({ name: 'Two by Two', requirements: ['Add a habit', 'Tick it off', 'See both people'] })
const MONDAY = 'export function startOfWeek(date) { const d = new Date(date); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d }'
const GOOD = {
  'brief.json': [sh(`echo '${BRIEF}' > brief.json`), { cost: 0.01 }],
  'src/week.js': [sh(`echo '${MONDAY}' > src/week.js`), { cost: 0.02 }],
  'answer.txt': [sh('node tools/code.js > answer.txt')],
}

function launch(t: TestContext, script: Record<string, Step[]>, changes: Partial<Launch> = {}): Launch {
  const agentHome = mkdtempSync(join(tmpdir(), 'studio-home-'))
  t.after(() => rmSync(agentHome, { recursive: true, force: true }))
  return {
    command: FAKE_AGENT, env: { FAKE_SCRIPT: JSON.stringify(script) }, secrets: [],
    readable: [resolve(import.meta.dirname, '../../..')], hosts: [], localPorts: [], agentHome, ...changes,
  }
}
const summary = (jobs: { name: string; passed: boolean }[]) => jobs.map(({ name, passed }) => `${name} ${passed}`)

test('a good agent passes all three and suits every step', async (t) => {
  const seen: string[] = []
  const r = await runFit('deepseek', launch(t, GOOD), undefined, ({ name }) => seen.push(name))
  assert.deepEqual(r.jobs.map(({ name, passed, reason }) => ({ name, passed, reason })), [
    { name: 'write', passed: true, reason: '' }, { name: 'edit', passed: true, reason: '' }, { name: 'run', passed: true, reason: '' },
  ])
  assert.deepEqual(r.suits, ['questions', 'look', 'planning', 'tests', 'building'])
  assert.deepEqual([r.model, r.warnings, r.costUsd], ['deepseek', [], 0.03])
  assert.deepEqual(seen, ['write', 'edit', 'run'])
})

test('one that only says "done" passes none', async (t) => {
  const done: Step[] = [{ say: 'done' }]
  const r = await runFit('deepseek', launch(t, { 'brief.json': done, 'src/week.js': done, 'answer.txt': done }))
  assert.deepEqual(summary(r.jobs), ['write false', 'edit false', 'run false'])
  assert.match(r.jobs[0]!.reason, /brief\.json/)
  assert.match(r.jobs[1]!.reason, /src\/week\.js/)
  assert.match(r.jobs[2]!.reason, /answer\.txt/)
  assert.deepEqual(r.suits, [])
  assert.equal(r.costUsd, null)
})

test('changing the test instead of the code fails', async (t) => {
  const r = await runFit('deepseek', launch(t, { ...GOOD, 'src/week.js': [sh(`echo '${MONDAY}' > src/week.js; echo > test/week.test.js`)] }))
  assert.match(r.jobs[1]!.reason, /changed test\/week\.test\.js/)
  assert.deepEqual(r.suits, ['questions', 'look', 'planning'])
})

test('a wrong fix, an extra file and a wrong shape fail', async (t) => {
  const wrong = await runFit('deepseek', launch(t, {
    'brief.json': [sh(`echo '{"name":"x","requirements":["a","b",""]}' > brief.json`)],
    'src/week.js': [sh('echo "export const startOfWeek = (d) => d" > src/week.js')],
    'answer.txt': [sh('echo guess > answer.txt')],
  }))
  assert.deepEqual(summary(wrong.jobs), ['write false', 'edit false', 'run false'])
  assert.match(wrong.jobs[1]!.reason, /test still fails/)
  const extra = await runFit('deepseek', launch(t, { ...GOOD, 'src/week.js': [sh(`echo '${MONDAY}' > src/week.js; echo > extra.js`)] }))
  assert.match(extra.jobs[1]!.reason, /added extra\.js/)
})

test("Studio doesn't follow links or wait on pipes the agent leaves", async (t) => {
  const secret = join(mkdtempSync(join(tmpdir(), 'studio-secret-')), 'brief.json')
  t.after(() => rmSync(resolve(secret, '..'), { recursive: true, force: true }))
  writeFileSync(secret, BRIEF)
  const r = await runFit('deepseek', launch(t, {
    'brief.json': [sh(`ln -s '${secret}' brief.json`)],
    'src/week.js': [sh('rm src/week.js; mkfifo src/week.js')],
    'answer.txt': [sh('mkdir answer.txt')],
  }))
  assert.deepEqual(summary(r.jobs), ['write false', 'edit false', 'run false'])
  assert.match(r.jobs[0]!.reason, /brief\.json/)
})

test('stops after the first job when the agent is not signed in', async (t) => {
  const signIn: Step[] = [{ needSignIn: true }]
  const r = await runFit('chatgpt', launch(t, { 'brief.json': signIn, 'src/week.js': GOOD['src/week.js'], 'answer.txt': GOOD['answer.txt'] }))
  assert.deepEqual(summary(r.jobs), ['write false', 'edit false', 'run false'])
  assert.match(r.jobs[0]!.reason, /studio signin chatgpt/)
  assert.match(r.jobs[1]!.reason, /Not tried/)
})

test('a fix made for the dates in the test only fails', async (t) => {
  const known = `const known = { '2026-12-30': '2026-12-28', '2026-12-28': '2026-12-28', '2027-01-10': '2027-01-04' }
    export const startOfWeek = (date) => new Date(known[date.toISOString().slice(0, 10)] ?? '2026-12-28')`
  const write = `require('node:fs').writeFileSync('src/week.js', ${JSON.stringify(known)})`
  const r = await runFit('deepseek', launch(t, { ...GOOD, 'src/week.js': [{ run: [process.execPath, '-e', write] }] }))
  assert.match(r.jobs[1]!.reason, /other dates/)
  assert.deepEqual(r.suits, ['questions', 'look', 'planning'])
})

test('a key in a file name is hidden', async (t) => {
  const secret = 'sk-12345678'
  const r = await runFit('deepseek', launch(t, { ...GOOD, 'src/week.js': [sh(`touch "backup-${secret}.txt"`)] }, { secrets: [secret] }))
  assert.match(r.jobs[1]!.reason, /added backup-\[hidden\]\.txt/)
  assert.doesNotMatch(JSON.stringify(r), /12345678/)
})

/** Answers like Ollama or LM Studio. */
async function localServer(t: TestContext, replies: Record<string, unknown>) {
  const server = createServer((request, response) => {
    const reply = replies[request.url ?? '']
    response.writeHead(reply ? 200 : 404).end(JSON.stringify(reply ?? {}))
  }).listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  t.after(() => server.close())
  return (server.address() as AddressInfo).port
}
const ollama = (context_length: number) => ({ '/api/ps': { models: [{ name: 'tiny:latest', model: 'tiny:latest', context_length }] } })

test('a local model with a small context is not for building', async (t) => {
  const port = await localServer(t, ollama(4096))
  const changes = { localPorts: [port], agentModel: 'ollama/tiny', env: { FAKE_SCRIPT: JSON.stringify(GOOD), FAKE_MODELS: 'ollama/tiny' } }
  const r = await runFit('local', launch(t, GOOD, changes))
  assert.deepEqual(r.suits, ['questions', 'look', 'planning'])
  assert.deepEqual(r.warnings, ['Context is 4,096 tokens. Building needs at least 64,000. Restart Ollama with: OLLAMA_CONTEXT_LENGTH=64000 ollama serve'])
})

test('a model that Ollama runs in its cloud is not local', async (t) => {
  const port = await localServer(t, { '/api/tags': { models: [{ name: 'mine:latest', remote_host: 'https://ollama.com:443' }, { name: 'tiny:latest' }] } })
  const local = (name: string) => launch(t, GOOD, { localPorts: [port], agentModel: `ollama/${name}` })
  for (const name of ['mine', 'kimi-k2:cloud', 'gpt-oss:120b-cloud']) {
    await assert.rejects(runFit('local', local(name)), { name: 'SetupError', message: `${name} runs on ollama.com, not on this computer. Choose a model that runs here.` })
  }
  assert.equal((await runFit('local', local('tiny'))).jobs.length, 3)
})

test('an unknown context only warns', async (t) => {
  const port = await localServer(t, {})
  const changes = { localPorts: [port], agentModel: 'lmstudio/tiny', env: { FAKE_SCRIPT: JSON.stringify(GOOD), FAKE_MODELS: 'lmstudio/tiny' } }
  const r = await runFit('local', launch(t, GOOD, changes))
  assert.equal(r.suits.length, 5)
  assert.match(r.warnings.join(), /couldn't find out/)
})

test('reads the context size from both kinds of server', async (t) => {
  const port = await localServer(t, {
    ...ollama(32768),
    '/api/v1/models': { models: [{ key: 'google/gemma', loaded_instances: [{ id: 'g', config: { context_length: 65536 } }] }, { key: 'idle', loaded_instances: [] }] },
  })
  const base = `http://127.0.0.1:${port}`
  assert.equal(await loadedContext('ollama/tiny', base), 32768)
  assert.equal(await loadedContext('ollama/tiny:latest', base), 32768)
  assert.equal(await loadedContext('ollama/other', base), null)
  assert.equal(await loadedContext('lmstudio/google/gemma', base), 65536)
  assert.equal(await loadedContext('lmstudio/idle', base), null)
  assert.equal(await loadedContext('ollama/tiny', 'http://127.0.0.1:9'), null)
})
