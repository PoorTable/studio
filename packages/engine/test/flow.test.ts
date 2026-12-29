import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Brief, parseAs, Plan, TaskEvidence, toYaml } from '@studio/project'
import { agreeUntil, gitIn, isDone, opened, until, world } from './fixture.ts'
import { brief, requirement } from './samples.ts'

test('goes from an idea to a finished product, with proof for every part', async (t) => {
  const w = world(t, { parts: 2 })
  const studio = await opened(w)
  const id = await studio.create('A habit tracker for couples')
  assert.equal(id, 'habit-tracker-couples')
  const state = await agreeUntil(studio, id, isDone)
  const folder = join(w.root, 'projects', id)

  assert.deepEqual([state.name, state.folder, state.waiting, state.doing, state.running, state.needsYou], ['Twosome', folder, null, null, false, false])
  assert.deepEqual(state.tasks.map(({ status, attempt }) => [status, attempt]), [['done', 1], ['done', 1]])
  assert.deepEqual(state.sentTo, ['Red Inc.'])
  assert.deepEqual(w.agent.calls.map(({ kind }) => kind), ['questions', 'questions', 'brief', 'look', 'plan', 'tests', 'build', 'tests', 'build'])
  assert.equal(state.costUsd?.toFixed(2), '0.90')

  assert.deepEqual(gitIn(folder, 'log', '--format=%s').split('\n').reverse(), [
    'Start with the starter project', 'Approve the brief', 'Use the look “Calm”', 'Plan T1 to T2', 'T1: Build part 1', 'T2: Build part 2',
  ])
  assert.match(gitIn(folder, 'log', '-1', '--format=%b'), /R2\.1/)
  assert.equal(gitIn(folder, 'status', '--porcelain'), '')
  assert.deepEqual(gitIn(folder, 'show', '--name-only', '--format=', 'HEAD').split('\n'), [
    'src/features/part-2/index.ts', 'studio/evidence/T2/R2.1-1280.png', 'studio/evidence/T2/R2.1-390.png', 'studio/evidence/T2/result.json', 'tests/acceptance/R2.spec.ts',
  ])
  const evidence = parseAs(TaskEvidence, readFileSync(join(folder, 'studio/evidence/T1/result.json'), 'utf8'))
  assert.deepEqual([evidence.builtBy, evidence.criteria[0]!.outcome, evidence.hints, evidence.costUsd?.toFixed(1)], [{ model: 'red', agentModel: null, attempts: 1 }, 'passed', ['How forms work'], '0.2'])
  assert.deepEqual(evidence.words, { R1: 'I want part 1', 'R1.1': 'Part 1 works' })
  assert.ok(existsSync(join(folder, 'studio/evidence/T1/R1.1.webm')), 'the recording stays here')
  const saved = parseAs(Brief, readFileSync(join(folder, 'studio/brief.yaml'), 'utf8'))
  assert.deepEqual([saved.name, saved.idea, saved.assumptions], ['Twosome', 'A habit tracker for couples', ['Who will use it? Both of us']])
  assert.equal(parseAs(Plan, readFileSync(join(folder, 'studio/plan.yaml'), 'utf8')).tasks.length, 2)
  assert.equal(readFileSync(join(folder, 'node_modules/.bin/tool'), 'utf8'), '1')
  assert.equal(w.blueprint.seen.installs, 1)

  const { preview } = await until(studio, id, ({ preview }) => preview)
  assert.equal(await (await fetch(preview!)).text(), 'hello')
  await studio.close()
  await assert.rejects(fetch(preview!))
  assert.deepEqual([w.blueprint.seen.stopped, w.blueprint.seen.serving.length], [w.blueprint.seen.serving.length, w.blueprint.seen.serving.length])
})

test('a part that only a person can judge gets no tests, is built and checked, and is never called tested', async (t) => {
  const byHand = brief([requirement(1), requirement(2, [{ id: 'R2.1', text: 'It feels calm', test: 'by-hand' }])])
  const w = world(t, { parts: 2, scripts: { brief: [({ write }) => write('brief.yaml', toYaml(byHand))] } })
  const studio = await opened(w)
  const id = await studio.create('habits')
  const state = await agreeUntil(studio, id, isDone)
  assert.deepEqual([w.agent.count('tests'), w.agent.count('build')], [1, 2])
  const { criteria, words } = state.tasks[1]!.evidence!
  assert.deepEqual([criteria.map(({ outcome }) => outcome), words], [['not-tested'], { R2: 'I want part 2', 'R2.1': 'It feels calm' }])
  assert.match(state.conversation.at(-1)!.text, /look at it yourself:\n- It feels calm/)
})

test('each result is newer than the ones before it, also when the clock is set back', async (t) => {
  let time = Date.parse('2027-01-01T10:00:00Z')
  const w = world(t, { parts: 3, now: () => new Date(time -= 60_000) })
  const studio = await opened(w)
  const id = await studio.create('habits')
  const { tasks } = await agreeUntil(studio, id, isDone)
  const times = tasks.map(({ evidence }) => Date.parse(evidence!.finishedAt))
  assert.deepEqual([times[1]! - times[0]!, times[2]! - times[1]!], [1, 1])
})
