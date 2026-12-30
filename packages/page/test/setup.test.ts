import type { SetupState } from '@studio/project'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readRoute } from '../browser/route.ts'
import { demoSetup } from '../demo/setup.ts'

test('an address can lead to setting up one model', () => {
  assert.deepEqual(readRoute('#/setup/claude'), { page: 'models', id: null, setup: 'claude' })
  assert.deepEqual(readRoute('#/setup/'), { page: 'models', id: null, setup: '' })
  assert.deepEqual(readRoute('#/models/twosome'), { page: 'models', id: 'twosome', setup: null })
})

test('the demo goes from a new computer to a model that was tried', async (t) => {
  const setup = demoSetup({ isFresh: true, paceMs: 1 })
  t.after(() => setup.close())
  const model = async (id: string) => (await setup.models()).find((each) => each.id === id)!
  const until = (fits: (state: SetupState) => boolean) => t.waitFor(async () => assert.ok(fits(await setup.state())))
  assert.match((await model('claude')).problem!, /needs Claude Code/)
  await setup.act({ do: 'install', need: 'claude' })
  await until(({ needs }) => needs[0]!.isReady && needs[0]!.work === null)
  assert.equal((await model('claude')).problem, 'Claude needs a key.')
  setup.setKeys({ claude: 'saved' })
  assert.deepEqual([(await model('claude')).problem, (await model('claude')).suits], [null, null])
  await setup.act({ do: 'test', model: 'claude', test: 'fit', localModel: null })
  await until(({ models }) => Boolean(models[0]!.tests.fit?.verdict))
  assert.equal((await model('claude')).suits?.length, 5)
})
