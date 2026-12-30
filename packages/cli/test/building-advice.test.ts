import type { ModelServer } from '@studio/agents'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { fakeLaunch, modelServerSaying } from '../../agents/test/fixture.ts'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { buildingAdvice } from '../src/building-advice.ts'
import { runFit } from '../src/fit.ts'
import { GOOD } from './good-agent.ts'

ownTempFolder()

test('says what would help a local model to build, or that nothing would', () => {
  const advice = (kind: ModelServer['kind'], loaded: number | null, most: number | null) => buildingAdvice(kind, { loaded, most })
  const restart = 'Context is 4,096 tokens. Building needs at least 64,000. Raise the context length in Ollama\'s settings, or restart it with: OLLAMA_CONTEXT_LENGTH=64000 ollama serve'
  const tooSmall = 'This model takes in at most 40,960 tokens. Building needs at least 64,000, so choose another model for building.'
  const forTheRest = 'It has 4,096 now. To give it all of them for other steps, which takes more memory,'
  assert.deepEqual(advice('ollama', 4096, null), { canBuild: false, warning: restart })
  assert.deepEqual(advice('ollama', 4096, 262_144), { canBuild: false, warning: restart })
  assert.deepEqual(advice('ollama', 4096, 40_960), { canBuild: false, warning: `${tooSmall} ${forTheRest} raise the context length in Ollama's settings, or restart it with: OLLAMA_CONTEXT_LENGTH=40960 ollama serve` })
  assert.deepEqual(advice('ollama', 40_960, 40_960), { canBuild: false, warning: tooSmall })
  assert.deepEqual(advice('ollama', null, 40_960), { canBuild: false, warning: tooSmall })
  assert.deepEqual(advice('lmstudio', 4096, 131_072), { canBuild: false, warning: 'Context is 4,096 tokens. Building needs at least 64,000. Raise the context length in LM Studio and load the model again.' })
  assert.deepEqual(advice('lmstudio', 4096, 40_960), { canBuild: false, warning: `${tooSmall} ${forTheRest} raise the context length in LM Studio and load the model again.` })
  assert.deepEqual(advice('ollama', 64_000, 262_144), { canBuild: true, warning: null })
  const unknown = "Studio couldn't find out this model's context size. Building needs at least 64,000 tokens."
  assert.deepEqual(advice('ollama', null, null), { canBuild: true, warning: unknown })
  assert.deepEqual(advice('ollama', null, 262_144), { canBuild: true, warning: unknown })
})

/** Gives every job to a good agent whose model runs on a server that says this about it. */
async function fitOf(t: TestContext, kind: ModelServer['kind'], replies: Record<string, unknown>) {
  const localModel = { kind, port: await modelServerSaying(t, replies), model: 'tiny', env: () => ({}) }
  return runFit('local', fakeLaunch(tempFolder(t), GOOD, { localModel, agentModel: `${kind}/tiny`, env: { FAKE_MODELS: `${kind}/tiny` } }))
}
const ollama = (context_length: number, most: number) => ({
  '/api/ps': { models: [{ name: 'tiny:latest', context_length }] },
  '/api/show tiny': { model_info: { 'tiny3.context_length': most } },
})

test('a local model that takes in too little is not for building, even when it passes everything', async (t) => {
  const r = await fitOf(t, 'ollama', ollama(40_960, 40_960))
  assert.deepEqual(r.jobs.map(({ passed }) => passed), [true, true, true, true])
  assert.deepEqual(r.suits, ['questions', 'look', 'planning'])
  assert.match(r.warnings.join(), /choose another model for building/)
})

test('a local model with room enough suits every step', async (t) => {
  const r = await fitOf(t, 'ollama', ollama(64_000, 262_144))
  assert.deepEqual([r.suits.length, r.warnings], [5, []])
})

test('an unknown context only warns', async (t) => {
  const r = await fitOf(t, 'lmstudio', {})
  assert.equal(r.suits.length, 5)
  assert.match(r.warnings.join(), /couldn't find out/)
})
