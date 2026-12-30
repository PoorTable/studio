import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { ModelInfo } from '@studio/project'
import { freePort, listen, setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { modelList } from '../src/models.ts'
import { agent } from '../src/together.ts'

const NOTHING = { ANTHROPIC_API_KEY: undefined, OPENAI_API_KEY: undefined, DEEPSEEK_API_KEY: undefined }

/** A computer with these agents installed. None may be started, so each leaves a file if it is. */
function installed(t: TestContext, programs: string[], env: Record<string, string> = {}) {
  const root = tempFolder(t)
  for (const name of programs) {
    writeFileSync(join(root, name), `#!/bin/sh\ntouch '${root}/started'\n`)
    chmodSync(join(root, name), 0o755)
  }
  setEnv(t, { ...NOTHING, PATH: root, STUDIO_HOME: join(root, 'studio'), ...env })
  const save = (path: string, text: string) => {
    mkdirSync(dirname(join(root, 'studio', path)), { recursive: true })
    writeFileSync(join(root, 'studio', path), text)
  }
  return { root, save, tested: (model: string, report: object) => save(`doctor/${model}.json`, JSON.stringify({ model, jobs: [{ name: 'look' }], warnings: [], refusals: [], costUsd: null, ...report })) }
}

const list = async (ports: number[] = []): Promise<Record<string, ModelInfo>> => Object.fromEntries((await modelList(ports)).map((model) => [model.id, model]))

test('says for each model what is missing, and starts none', async (t) => {
  const { root } = installed(t, ['claude-agent-acp', 'codex-acp', 'opencode'], { DEEPSEEK_API_KEY: 'sk-test' })
  const { claude, chatgpt, deepseek, local } = await list([await freePort()])
  assert.match(claude!.problem!, /^Claude needs a key, and ANTHROPIC_API_KEY isn't set in Studio's terminal\./)
  assert.match(chatgpt!.problem!, /^ChatGPT isn't signed in\. Run studio signin chatgpt in a terminal, or .*OPENAI_API_KEY/)
  assert.equal(deepseek!.problem, null)
  assert.match(local!.problem!, /^Neither Ollama nor LM Studio is running/)
  assert.deepEqual([deepseek!.label, deepseek!.company, deepseek!.suggestedEnv], ['DeepSeek', 'DeepSeek', 'DEEPSEEK_API_KEY'])
  assert.ok(Object.values({ claude, chatgpt, deepseek, local }).every((model) => model!.suits === null && model!.notes!.length === 0), 'none was tested')
  assert.ok(!existsSync(join(root, 'started')))
})

test('a program that is not installed comes with the way to install it', async (t) => {
  installed(t, [], { ANTHROPIC_API_KEY: 'sk-test' })
  assert.match((await list()).claude!.problem!, /Install it with: npm install -g @agentclientprotocol\/claude-agent-acp/)
})

test('a sign-in is enough, and then no key is suggested, which could cost extra', async (t) => {
  const { save } = installed(t, ['codex-acp'], { OPENAI_API_KEY: 'sk-test' })
  assert.equal((await list()).chatgpt!.suggestedEnv, 'OPENAI_API_KEY')
  save('agents/chatgpt/.codex/auth.json', '{}')
  const { problem, suggestedEnv } = (await list()).chatgpt!
  assert.deepEqual([problem, suggestedEnv], [null, null])
})

test('a local model needs a server that answers', async (t) => {
  installed(t, ['opencode'])
  const port = await listen(t, createServer((_, response) => response.end('{}')))
  assert.equal((await list([await freePort(), port])).local!.problem, null)
})

test('the last test of a model says which steps it suits, and what else it found', async (t) => {
  const { tested } = installed(t, ['opencode'], { DEEPSEEK_API_KEY: 'sk-test' })
  tested('deepseek', { suits: ['questions', 'look', 'planning', 'tests', 'building'] })
  tested('local', { suits: ['questions', 'look', 'planning'], warnings: ['Context is 4,096 tokens.'], localModel: 'qwen3:8b' })
  tested('chatgpt', { suits: [] })
  const { deepseek, local, chatgpt } = await list()
  assert.deepEqual(deepseek!.suits, ['questions', 'design', 'planning', 'tests', 'building'])
  assert.deepEqual([local!.suits, local!.localModel], [['questions', 'design', 'planning'], 'qwen3:8b'])
  assert.deepEqual(local!.notes, ['Tested with qwen3:8b.', 'Context is 4,096 tokens.'])
  assert.deepEqual([chatgpt!.suits, chatgpt!.notes], [[], ['It failed its last test. To see why, run: studio doctor chatgpt']])
})

test('a result from before models had to write a look counts as none', async (t) => {
  const { save } = installed(t, [])
  save('doctor/local.json', JSON.stringify({ model: 'local', jobs: ['write', 'edit', 'run'].map((name) => ({ name, passed: true })), suits: ['questions', 'look', 'planning'], warnings: [] }))
  assert.equal((await list()).local!.suits, null)
})

test('a damaged result counts as none', async (t) => {
  const { save } = installed(t, [])
  save('doctor/claude.json', '{"suits":')
  save('doctor/chatgpt.json', '{"suits":["flying"],"warnings":"x"}')
  const { claude, chatgpt } = await list()
  assert.deepEqual([claude!.suits, chatgpt!.suits], [null, null])
})

test('an app that lacks a key says where to set it, and starts nothing', async (t) => {
  const { root } = installed(t, ['claude-agent-acp'])
  const job = { workingCopy: root, prompt: 'Build it', timeLimitMs: 1000, allowPackages: false, signal: new AbortController().signal }
  await assert.rejects(agent({ model: 'claude', localModel: null, passEnv: ['ANTHROPIC_API_KEY'] }, job), /^SetupError: ANTHROPIC_API_KEY isn't set in the terminal that runs Studio\./)
  assert.ok(!existsSync(join(root, 'started')))
})
