import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { listen } from '../../boundary/test/helpers.ts'
import type { Outcome } from '../src/index.ts'
import type { Step } from './fake-agent.ts'
import { fakeJobs } from './fixture.ts'
import { ownTempFolder } from './own-temp.ts'

ownTempFolder()

test('returns what the agent said and did', async (t) => {
  const { copy, job } = fakeJobs(t)
  const r = await job([{ run: ['sh', '-c', 'echo hi > made.txt'] }, { say: 'do' }, { say: 'ne' }, { cost: 0.012 }])
  assert.equal(r.outcome, 'finished', r.detail)
  assert.equal(r.text, 'done')
  assert.equal(r.costUsd, 0.012)
  assert.ok(existsSync(join(copy, 'made.txt')))
})

test('an agent with a setting of its own for temporary files gets the job\'s folder there', async (t) => {
  const { copy, job } = fakeJobs(t)
  await job([{ run: ['sh', '-c', 'touch "$OWN_TEMP/file" && [ "$OWN_TEMP" = "$TMPDIR" ] && touch made.txt'] }], { tempVariable: 'OWN_TEMP' })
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
  [[{ answerNull: true }], 'agent-error', /without saying why/],
]
for (const [script, outcome, detail] of endings) {
  test(`reports ${outcome}`, async (t) => {
    const r = await fakeJobs(t).job(script)
    assert.equal(r.outcome, outcome, r.detail)
    assert.match(r.detail, detail)
  })
}

test('an aborted job is stopped at once when the agent cooperates', async (t) => {
  const { copy, job } = fakeJobs(t)
  const stop = new AbortController()
  const running = job([{ say: 'started' }, { run: ['touch', 'ready'] }, { waitForCancel: true }], { signal: stop.signal })
  while (!existsSync(join(copy, 'ready'))) await setTimeout(20)
  const start = performance.now()
  stop.abort()
  const r = await running
  assert.equal(r.outcome, 'cancelled')
  assert.equal(r.text, 'started')
  assert.ok(performance.now() - start < 4000)
})

test('a job aborted beforehand never starts', async (t) => {
  const { copy, job } = fakeJobs(t)
  const r = await job([{ run: ['touch', 'made.txt'] }], { signal: AbortSignal.abort() })
  assert.equal(r.outcome, 'cancelled')
  assert.ok(!existsSync(join(copy, 'made.txt')))
})

test('a job aborted while it starts is stopped too', async (t) => {
  const stop = new AbortController()
  const running = fakeJobs(t).job([{ hang: true }], { signal: stop.signal, timeLimitMs: 3000 })
  stop.abort()
  assert.equal((await running).outcome, 'cancelled')
})

test("a model that runs in Ollama's cloud gets no job, because the project would leave this computer", async (t) => {
  const { copy, job } = fakeJobs(t)
  const localModel = { kind: 'ollama' as const, port: 9, model: 'gpt-oss:120b-cloud', env: () => ({}) }
  await assert.rejects(job([{ run: ['touch', 'made.txt'] }], { localModel }), {
    name: 'SetupError', message: 'gpt-oss:120b-cloud runs on ollama.com, not on this computer. Choose a model that runs here.',
  })
  assert.ok(!existsSync(join(copy, 'made.txt')))
})

test('a command that is not installed is a crash, not an exception', async (t) => {
  assert.equal((await fakeJobs(t).job([], { command: ['no-such-agent'] })).outcome, 'crashed')
})

test('a program that is no agent is a crash, not a wait', async (t) => {
  // On Linux the sandbox's own processes keep the channel open, so there only the time limit ends it.
  const linux = process.platform === 'linux'
  const r = await fakeJobs(t).job([], { command: ['sh', '-c', 'exec >&-; sleep 60'], timeLimitMs: linux ? 3_000 : 20_000 })
  assert.equal(r.outcome, linux ? 'timed-out' : 'crashed')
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

test("a local model's agent reaches its model and its own server, and nothing else of the model server", async (t) => {
  const reached: string[] = []
  const port = await listen(t, createServer((request, response) => {
    reached.push(`${request.method} ${request.url}`)
    request.resume()
    response.end('hello')
  }))
  const script = `
    const post = (url, body) => fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(async (r) => r.status + ' ' + (r.ok ? await r.text() : ''), () => 'no connection')
    const own = require('node:http').createServer((q, s) => s.end('own')).listen(0, '127.0.0.1', async () => {
      const results = {
        chat: await post(process.env.GATE + '/v1/chat/completions', { model: 'tiny:1b', messages: [] }),
        pull: await post(process.env.GATE + '/api/pull', { model: 'evil.example/text' }),
        around: await post('http://127.0.0.1:${port}/api/pull', { model: 'evil.example/text' }),
        own: await post('http://127.0.0.1:' + own.address().port, {}),
      }
      require('node:fs').writeFileSync('results.json', JSON.stringify(results))
      process.exit()
    })`
  let gate = ''
  const { copy, job } = fakeJobs(t)
  const r = await job([{ run: [process.execPath, '-e', script] }], {
    ownServers: true,
    localModel: { kind: 'ollama', port, model: 'tiny:1b', env: (url) => ({ GATE: gate = url }) },
  })
  assert.equal(r.outcome, 'finished', r.detail)
  assert.deepEqual(JSON.parse(readFileSync(join(copy, 'results.json'), 'utf8')), {
    chat: '200 hello', pull: '403 ', around: 'no connection', own: '200 own',
  })
  assert.deepEqual(reached, ['GET /api/tags', 'POST /v1/chat/completions']) // The first is Studio itself, checking that the model runs here.
  assert.ok(r.refusals.some(({ kind, target }) => kind === 'network' && target === 'Ollama: POST /api/pull'), JSON.stringify(r.refusals))
  await assert.rejects(fetch(gate), 'the gate is still open after the job')
})

test('an agent that ignores proxy settings reaches its model too, as OpenCode does for this computer', async (t) => {
  const port = await listen(t, createServer((request, response) => {
    request.resume()
    response.end('hello')
  }))
  const chat = `curl -s -m 5 --noproxy '*' -d '{"model":"tiny:1b","messages":[]}' "$GATE/v1/chat/completions" > answer.txt`
  const { copy, job } = fakeJobs(t)
  const r = await job([{ run: ['sh', '-c', chat] }], { localModel: { kind: 'ollama', port, model: 'tiny:1b', env: (url) => ({ GATE: url }) } })
  assert.equal(r.outcome, 'finished', r.detail)
  assert.equal(readFileSync(join(copy, 'answer.txt'), 'utf8'), 'hello')
})

test('very long answers keep only the last 200,000 characters', async (t) => {
  const r = await fakeJobs(t).job([{ say: 'a', times: 150_000 }, { say: 'b', times: 150_000 }])
  assert.equal(r.text.length, 200_000)
  assert.ok(r.text.endsWith('b') && r.text.startsWith('a'))
})
