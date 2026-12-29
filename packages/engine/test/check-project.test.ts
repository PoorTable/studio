import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { CheckResult } from '@studio/project'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { checkProject } from '../src/index.ts'
import { agreeUntil, fakeBlueprint, gitIn, isDone, isWaitingFor, opened, world } from './fixture.ts'
import { settings } from './samples.ts'

/** A finished app of one part, and Studio is closed. */
async function finishedApp(t: TestContext) {
  const studio = await opened(world(t))
  const id = await studio.create('One part', settings())
  const { folder } = await agreeUntil(studio, id, isDone)
  await studio.close()
  const [home, blueprint] = [join(tempFolder(t), 'home'), fakeBlueprint()]
  const seen: CheckResult[] = []
  return { folder, home, blueprint, seen, check: () => checkProject({ folder, home, blueprint, onResult: (result) => seen.push(result) }) }
}

test('checks a project as it is now, and changes nothing in it', async (t) => {
  const { folder, home, blueprint, seen, check } = await finishedApp(t)
  const fine = await check()
  assert.deepEqual(fine.checks.map(({ check: name, outcome }) => `${name} ${outcome}`), ['code passed', 'modules passed', 'design passed', 'unit passed', 'acceptance passed', 'accessibility passed'])
  assert.deepEqual(seen, fine.checks)
  assert.deepEqual([fine.unbuilt, blueprint.seen.requests[0]!.task.criteria], [[], ['R1.1']])
  assert.equal(blueprint.seen.installs, 0, 'the packages that Studio put there are the right ones')

  const before = [gitIn(folder, 'rev-parse', 'HEAD'), gitIn(folder, 'for-each-ref')]
  writeFileSync(join(folder, 'src/features/part-1/index.ts'), 'export {}\n')
  writeFileSync(join(folder, 'package-lock.json'), '{"lockfileVersion":3,"changed":true}')
  const status = gitIn(folder, 'status', '--porcelain')
  const broken = await check()
  assert.deepEqual(broken.checks.slice(-2).map(({ outcome, failures }) => [outcome, failures]), [['failed', ['R1.1: nothing there']], ['not-run', []]])
  assert.equal(blueprint.seen.installs, 1, 'other packages are installed first')
  assert.deepEqual([gitIn(folder, 'rev-parse', 'HEAD'), gitIn(folder, 'for-each-ref')], before)
  assert.equal(gitIn(folder, 'status', '--porcelain'), status)
  assert.deepEqual(readdirSync(join(home, 'check')), [])
})

test('names the criteria whose tests nobody has seen failing', async (t) => {
  const { folder, check } = await finishedApp(t)
  assert.deepEqual((await check()).neverFailed, [])
  const file = join(folder, 'studio/evidence/T1/result.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), neverFailed: ['R1.1'] }))
  const { checks, neverFailed } = await check()
  assert.deepEqual([checks.every(({ outcome }) => outcome === 'passed'), neverFailed], [true, ['R1.1']])
})

test('says when the folder holds no app', async (t) => {
  const folder = tempFolder(t)
  await assert.rejects(checkProject({ folder, home: join(folder, 'home'), blueprint: fakeBlueprint() }), /isn't an app that Studio made/)
  assert.ok(!existsSync(join(folder, 'home')))
})

test('an app stops before anything is built when this computer lacks something for the checks', async (t) => {
  const usual = fakeBlueprint()
  let lacks: string | null = 'The checks need a browser. Get it with: a command'
  const w = world(t, { blueprint: Object.assign(usual, { checks: { ...usual.checks, missing: () => lacks } }) })
  const studio = await opened(w)
  const id = await studio.create('One part', settings())
  const { waiting } = await agreeUntil(studio, id, isWaitingFor('problem'))
  assert.deepEqual(waiting, { for: 'problem', detail: "Studio can't go on: The checks need a browser. Get it with: a command" })
  assert.ok(!w.agent.calls.some(({ kind }) => ['plan', 'tests', 'build'].includes(kind)))
  lacks = null
  await studio.act(id, { do: 'continue' })
  await agreeUntil(studio, id, isDone)
})
