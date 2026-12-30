import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import type { Repository } from '../src/repository.ts'
import { LOCK_FILE, openWorkshop } from '../src/workshop.ts'
import { fakeBlueprint } from './fixture.ts'

test('packages that an install left out are never kept for the next time', async (t) => {
  const folder = tempFolder(t)
  const repository = { copyTo: async () => {}, tree: async () => new Map([[LOCK_FILE, { hash: 'abc' }]]) } as unknown as Repository
  let isGood = false
  const workshop = openWorkshop(folder, repository, fakeBlueprint({
    async install(place) {
      mkdirSync(join(place, 'node_modules'))
      if (isGood) writeFileSync(join(place, 'node_modules/tool'), '1')
    },
  }))
  await assert.rejects(workshop.packagesFor('main'), /left nothing behind/)
  assert.equal(await workshop.hasPackages('main'), false)
  mkdirSync(join(folder, 'packages/abc'), { recursive: true }) // As an earlier version of Studio may have kept it.
  assert.equal(await workshop.hasPackages('main'), false)
  isGood = true
  assert.ok(existsSync(join(await workshop.packagesFor('main'), 'tool')))
  assert.equal(await workshop.hasPackages('main'), true)
})
