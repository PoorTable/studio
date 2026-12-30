import assert from 'node:assert/strict'
import { mkdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { createAgentHome, studioHome } from '../src/home.ts'
import { fakeJobs } from './fixture.ts'

test('keeps its files in ~/.studio, or where STUDIO_HOME says', (t) => {
  setEnv(t, { STUDIO_HOME: undefined })
  assert.equal(studioHome(), join(homedir(), '.studio'))
  setEnv(t, { STUDIO_HOME: '/elsewhere' })
  assert.equal(studioHome(), '/elsewhere')
})

test("an agent's folder that leads somewhere else is refused", async (t) => {
  const root = tempFolder(t)
  mkdirSync(join(root, 'private'))
  symlinkSync(join(root, 'private'), join(root, 'link'))
  symlinkSync(join(root, 'nowhere'), join(root, 'broken'))
  writeFileSync(join(root, 'file'), '')
  for (const name of ['link', 'broken', 'file']) {
    await assert.rejects(createAgentHome(join(root, name)), { name: 'SetupError', message: /isn't an ordinary folder/ })
    await assert.rejects(fakeJobs(t).job([], { agentHome: join(root, name) }), { name: 'SetupError' })
  }
  await createAgentHome(join(root, 'link', 'agents', 'fake')) // Only the last part has to be real.
})

test("the agent's folder is created for the user only", async (t) => {
  const { agentHome, job } = fakeJobs(t)
  const fresh = join(agentHome, 'agents', 'fake')
  assert.equal((await job([], { agentHome: fresh })).outcome, 'finished')
  assert.equal(statSync(fresh).mode & 0o777, 0o700)
})
