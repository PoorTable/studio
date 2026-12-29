import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertRunsHere, MODEL_SERVERS, serverFor, type ModelServer } from '../src/model-servers.ts'
import { modelServerSaying } from './fixture.ts'

test('a name says which server has the model', () => {
  assert.deepEqual(serverFor('qwen3:8b'), { kind: 'ollama', port: 11434, model: 'qwen3:8b' })
  assert.deepEqual(serverFor('someone/qwen3:8b'), { kind: 'ollama', port: 11434, model: 'someone/qwen3:8b' })
  assert.deepEqual(serverFor('lmstudio/google/gemma'), { kind: 'lmstudio', port: 1234, model: 'google/gemma' })
})

test('a model that Ollama runs in its cloud is not local', async (t) => {
  const port = await modelServerSaying(t, { '/api/tags': { models: [{ name: 'mine:latest', remote_host: 'https://ollama.com:443' }, { name: 'tiny:latest' }] } })
  for (const model of ['mine', 'kimi-k2:cloud', 'gpt-oss:120b-cloud']) {
    await assert.rejects(assertRunsHere({ kind: 'ollama', port, model }), {
      name: 'SetupError', message: `${model} runs on ollama.com, not on this computer. Choose a model that runs here.`,
    })
  }
  await assertRunsHere({ kind: 'ollama', port, model: 'tiny' })
  await assertRunsHere({ kind: 'lmstudio', port, model: 'mine' })
})

test('reads the context size from both kinds of server', async (t) => {
  const port = await modelServerSaying(t, {
    '/api/ps': { models: [{ name: 'tiny:latest', model: 'tiny:latest', context_length: 32_768 }] },
    '/api/show tiny': { model_info: { 'general.architecture': 'tiny3', 'tiny3.embedding_length': 4096, 'tiny3.context_length': 40_960 } },
    '/api/v1/models': { models: [{ key: 'google/gemma', max_context_length: 131_072, loaded_instances: [{ id: 'g', config: { context_length: 65_536 } }] }, { key: 'idle', loaded_instances: [] }] },
  })
  const read = (kind: ModelServer['kind'], model: string, at = port) => MODEL_SERVERS[kind].contextOf({ kind, port: at, model })
  assert.deepEqual(await read('ollama', 'tiny'), { loaded: 32_768, most: 40_960 })
  assert.deepEqual(await read('ollama', 'tiny:latest'), { loaded: 32_768, most: null })
  assert.deepEqual(await read('ollama', 'other'), { loaded: null, most: null })
  assert.deepEqual(await read('lmstudio', 'google/gemma'), { loaded: 65_536, most: 131_072 })
  assert.deepEqual(await read('lmstudio', 'idle'), { loaded: null, most: null })
  assert.deepEqual(await read('ollama', 'tiny', 9), { loaded: null, most: null })
})
