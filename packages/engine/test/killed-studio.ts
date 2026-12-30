// The program that `killed.test.ts` kills: Studio with everything pretended but its own work on files and Git.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { agreeUntil, isDone, opened, world } from './fixture.ts'

const root = process.argv[2]!
const nothingToTidy = { after() {} } as unknown as TestContext // The test removes the whole folder.
const studio = await opened(world(nothingToTidy, {
  parts: 2, home: join(root, 'home'), projects: join(root, 'projects'),
  report: async (project) => writeFileSync(join(project, 'studio/evidence/index.html'), '<h1>Proof</h1>'),
}))
const id = studio.apps()[0]?.id ?? await studio.create('habits')
await agreeUntil(studio, id, isDone)
await studio.close()
