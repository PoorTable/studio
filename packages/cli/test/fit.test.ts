import type { Launch, ModelServer } from '@studio/agents'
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
import { buildingAdvice, contextOf, runFit } from '../src/index.ts'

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
    readable: [resolve(import.meta.dirname, '../../..')], hosts: [], agentHome, ...changes,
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

/** Answers like Ollama or LM Studio. `/api/show` is Ollama's question about one model. */
async function localServer(t: TestContext, replies: Record<string, unknown>) {
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const part of request.setEncoding('utf8')) body += part
    const url = request.method === 'POST' ? `${request.url} ${JSON.parse(body).model}` : request.url!
    const reply = replies[url]
    response.writeHead(reply ? 200 : 404).end(JSON.stringify(reply ?? {}))
  }).listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  t.after(() => server.close())
  return (server.address() as AddressInfo).port
}
const ollama = (context_length: number, most?: number) => ({
  '/api/ps': { models: [{ name: 'tiny:latest', model: 'tiny:latest', context_length }] },
  ...(most && { '/api/show tiny': { model_info: { 'general.architecture': 'tiny3', 'tiny3.embedding_length': 4096, 'tiny3.context_length': most } } }),
})
const lmStudio = (context_length: number, max_context_length?: number) => ({
  '/api/v1/models': { models: [{ key: 'tiny', max_context_length, loaded_instances: [{ id: 't', config: { context_length } }] }] },
})
const onServer = (port: number, kind: ModelServer['kind'] = 'ollama', model = 'tiny'): Partial<Launch> => ({
  localModel: { kind, port, model, env: () => ({}) }, agentModel: `${kind}/${model}`,
  env: { FAKE_SCRIPT: JSON.stringify(GOOD), FAKE_MODELS: `${kind}/${model}` },
})

test('says what would help a local model to build, or that nothing would', () => {
  const advice = (kind: ModelServer['kind'], loaded: number | null, most: number | null) => buildingAdvice(kind, { loaded, most })
  const restart = 'Context is 4,096 tokens. Building needs at least 64,000. Restart Ollama with: OLLAMA_CONTEXT_LENGTH=64000 ollama serve'
  const tooSmall = 'This model takes in at most 40,960 tokens. Building needs at least 64,000, so choose another model for building.'
  const forTheRest = 'It has 4,096 now. To give it all of them for other steps, which takes more memory,'
  assert.deepEqual(advice('ollama', 4096, null), { canBuild: false, warning: restart })
  assert.deepEqual(advice('ollama', 4096, 262_144), { canBuild: false, warning: restart })
  assert.deepEqual(advice('ollama', 4096, 40_960), { canBuild: false, warning: `${tooSmall} ${forTheRest} restart Ollama with: OLLAMA_CONTEXT_LENGTH=40960 ollama serve` })
  assert.deepEqual(advice('ollama', 40_960, 40_960), { canBuild: false, warning: tooSmall })
  assert.deepEqual(advice('ollama', null, 40_960), { canBuild: false, warning: tooSmall })
  assert.deepEqual(advice('lmstudio', 4096, 131_072), { canBuild: false, warning: 'Context is 4,096 tokens. Building needs at least 64,000. Raise the context length in LM Studio and load the model again.' })
  assert.deepEqual(advice('lmstudio', 4096, 40_960), { canBuild: false, warning: `${tooSmall} ${forTheRest} raise the context length in LM Studio and load the model again.` })
  assert.deepEqual(advice('ollama', 64_000, 262_144), { canBuild: true, warning: null })
  const unknown = "Studio couldn't find out this model's context size. Building needs at least 64,000 tokens."
  assert.deepEqual(advice('ollama', null, null), { canBuild: true, warning: unknown })
  assert.deepEqual(advice('ollama', null, 262_144), { canBuild: true, warning: unknown })
})

test('a local model that takes in too little is not for building, even when it passes everything', async (t) => {
  const r = await runFit('local', launch(t, GOOD, onServer(await localServer(t, ollama(40_960, 40_960)))))
  assert.deepEqual(r.jobs.map(({ passed }) => passed), [true, true, true])
  assert.deepEqual(r.suits, ['questions', 'look', 'planning'])
  assert.match(r.warnings.join(), /choose another model for building/)
})

test('a local model with room enough suits every step', async (t) => {
  const r = await runFit('local', launch(t, GOOD, onServer(await localServer(t, ollama(64_000, 262_144)))))
  assert.deepEqual([r.suits.length, r.warnings], [5, []])
})

test('a model that Ollama runs in its cloud is not local', async (t) => {
  const port = await localServer(t, { '/api/tags': { models: [{ name: 'mine:latest', remote_host: 'https://ollama.com:443' }, { name: 'tiny:latest' }] } })
  const local = (name: string) => launch(t, GOOD, onServer(port, 'ollama', name))
  for (const name of ['mine', 'kimi-k2:cloud', 'gpt-oss:120b-cloud']) {
    await assert.rejects(runFit('local', local(name)), { name: 'SetupError', message: `${name} runs on ollama.com, not on this computer. Choose a model that runs here.` })
  }
  assert.equal((await runFit('local', local('tiny'))).jobs.length, 3)
})

test('an unknown context only warns', async (t) => {
  const r = await runFit('local', launch(t, GOOD, onServer(await localServer(t, {}), 'lmstudio')))
  assert.equal(r.suits.length, 5)
  assert.match(r.warnings.join(), /couldn't find out/)
})

test('reads the context size from both kinds of server', async (t) => {
  const port = await localServer(t, {
    ...ollama(32768, 40_960),
    '/api/v1/models': { models: [{ key: 'google/gemma', max_context_length: 131_072, loaded_instances: [{ id: 'g', config: { context_length: 65536 } }] }, { key: 'idle', loaded_instances: [] }] },
  })
  const read = (kind: ModelServer['kind'], model: string, at = port) => contextOf({ kind, port: at, model })
  assert.deepEqual(await read('ollama', 'tiny'), { loaded: 32768, most: 40_960 })
  assert.deepEqual(await read('ollama', 'tiny:latest'), { loaded: 32768, most: null })
  assert.deepEqual(await read('ollama', 'other'), { loaded: null, most: null })
  assert.deepEqual(await read('lmstudio', 'google/gemma'), { loaded: 65536, most: 131_072 })
  assert.deepEqual(await read('lmstudio', 'idle'), { loaded: null, most: null })
  assert.deepEqual(await read('ollama', 'tiny', 9), { loaded: null, most: null })
})
