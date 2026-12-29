import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as soon } from 'node:timers/promises'
import type { AppRecord } from '../src/record.ts'
import { openSites } from '../src/sites.ts'
import type { Workshop } from '../src/workshop.ts'
import { fakeBlueprint } from './fixture.ts'

/** Sites for apps that only have a commit to show. No Git and no files. */
function sites(blueprint = fakeBlueprint()) {
  const copies = new Set<string>()
  let count = 0
  const workshop = {
    copy: async (name: string, commit: string) => { const copy = `${commit}/${name}-${++count}`; copies.add(copy); return copy },
    remove: async (copy: string) => void copies.delete(copy),
  } as unknown as Workshop
  const failures: string[] = []
  const all = openSites(blueprint, { change: () => {}, failed: (id, _, detail) => failures.push(`${id}: ${detail}`) })
  const app = (id: string, commit: string | null) => ({ id, workshop, record: { look: null, commit, shown: commit, hold: null, lookWanted: false } as AppRecord })
  const shown = async (id: string, isNew: (url: string | null) => boolean) => {
    while (!isNew(all.previewOf(id))) await soon()
    return all.previewOf(id)!
  }
  return { all, app, shown, copies, failures, blueprint }
}

test('the site from before stays until the new one answers, then its copy goes', async () => {
  const blueprint = fakeBlueprint()
  const { serve } = blueprint
  const isReady = Promise.withResolvers<void>()
  let starts = 0
  blueprint.serve = async (...given) => { if (++starts === 2) await isReady.promise; return serve(...given) }
  const { all, app, shown, copies } = sites(blueprint)
  all.update(app('a', 'one'))
  const before = await shown('a', Boolean)
  all.update(app('a', 'two'))
  all.update(app('a', 'two'))
  while (starts < 2) await soon()
  assert.equal(all.previewOf('a'), before)
  assert.equal((await fetch(before)).status, 200)
  isReady.resolve()
  const after = await shown('a', (url) => url !== before)
  assert.equal((await fetch(after)).status, 200)
  await all.close()
  await assert.rejects(fetch(before))
  await assert.rejects(fetch(after))
  assert.deepEqual([copies.size, starts], [0, 2])
})

test('at most three apps have a site, and looking at one never starts another round', async () => {
  const { all, app, shown, blueprint } = sites()
  for (const id of ['a', 'b', 'c']) { all.glance(app(id, 'one')); await shown(id, Boolean) }
  const first = all.previewOf('a')!
  all.update(app('d', 'one'))
  await shown('d', Boolean)
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => all.previewOf(id) !== null), [false, true, true, true])
  all.glance(app('a', 'one'))
  assert.equal(blueprint.seen.serving.length, 4)
  await all.close()
  await assert.rejects(fetch(first))
  assert.equal(blueprint.seen.stopped, 4)
})

test('a site that answers with an error, or that ends, is not shown', async () => {
  const blueprint = fakeBlueprint()
  const { serve } = blueprint
  const { all, app, shown, copies, failures } = sites(blueprint)
  blueprint.serve = async (...given) => ({ ...(await serve(...given)), url: 'http://127.0.0.1:1' })
  all.update(app('a', 'one'))
  while (failures.length === 0 || copies.size > 0) await soon()
  assert.equal(all.previewOf('a'), null)

  const ending = Promise.withResolvers<string>()
  blueprint.serve = async (...given) => ({ ...(await serve(...given)), ended: ending.promise })
  all.update(app('a', 'two'))
  await shown('a', Boolean)
  ending.resolve('out of memory')
  await shown('a', (url) => url === null)
  await all.close()
  assert.equal(blueprint.seen.serving.length, blueprint.seen.stopped)
})
