import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { agreeUntil, choice, fakeBlueprint, filesIn, gitIn, isDone, isWaitingFor, opened, until, withModels, world, type Script, type World } from './fixture.ts'

const [red, home] = [choice('red'), choice('local', 'tiny')]
const broken: Script = ({ write }) => write('src/features/part-1/index.ts', 'BROKEN')
/** Works until it's told to stop, as `runJob` does. */
const endless: Script = ({ job }) => new Promise((resolve) => job.signal.addEventListener('abort', () => resolve({ outcome: 'cancelled', costUsd: 0.5 }), { once: true }))
const isBuilding = (w: World) => () => w.agent.count('build') === 1

describe('"local only"', { concurrency: 2 }, () => {
  test('never uses a cloud model, not even when the local one fails at everything', async (t) => {
    const fail: Script = () => ({ outcome: 'crashed', detail: 'out of memory' })
    const w = world(t, { scripts: { build: [fail, fail, fail] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([red, home, choice('blue')], { localOnly: true }))
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isWaitingFor('help'))
    assert.deepEqual([...new Set(w.agent.calls.map(({ model }) => model))], ['tiny'])
    assert.deepEqual(state.sentTo, [])
    assert.ok(w.knowledge.searches.every(({ cloud }) => !cloud))
    await studio.act(id, { do: 'help', answer: 'Try again' })
    await until(studio, id, isDone)
    assert.deepEqual([...new Set(w.agent.calls.map(({ model }) => model))], ['tiny'])
    // Results are committed, and a cloud model may work on the project later.
    assert.deepEqual(studio.app(id)!.tasks[0]!.evidence!.hints, [])
    assert.ok(!gitIn(join(w.root, 'projects', id), 'ls-files').split('\n').some((path) => readFileSync(join(w.root, 'projects', id, path), 'utf8').includes('How forms work')))
  })

  test('waits when no local model is chosen', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    await studio.setDefaults(withModels([red], { localOnly: true }))
    const id = await studio.create('habits')
    const { waiting } = await until(studio, id, ({ waiting }) => waiting)
    assert.ok(waiting?.for === 'problem' && /local only/.test(waiting.detail))
    assert.equal(w.agent.calls.length, 0)
  })

  test('stops a cloud model in the middle of its job, and nothing more goes there', async (t) => {
    const w = world(t, { scripts: { build: [endless] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([red, home]))
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isBuilding(w))
    await studio.act(id, { do: 'settings', settings: withModels([red, home], { localOnly: true }) })
    const state = await until(studio, id, isDone)
    const kinds = w.agent.calls.map(({ kind, model }) => `${kind} ${model}`)
    assert.deepEqual(kinds.slice(kinds.indexOf('build red') + 1), ['build tiny'])
    assert.deepEqual(state.sentTo, ['Red Inc.'], 'what it has received stays known')
  })

  test('is looked at again right before the job, when it was switched on after the step was picked', async (t) => {
    const w = world(t)
    let turnOn = async () => {}
    w.options.contextOf = async () => { await turnOn(); return 200_000 }
    const studio = await opened(w)
    await studio.setDefaults(withModels([red, home]))
    const id = await studio.create('habits')
    turnOn = async () => { turnOn = async () => {}; await studio.act(id, { do: 'settings', settings: withModels([red, home], { localOnly: true }) }) }
    await until(studio, id, isWaitingFor('answer'))
    assert.deepEqual([...new Set(w.agent.calls.map(({ model }) => model))], ['tiny'])
  })

  test('also covers the lesson, which would go to the model that built the part', async (t) => {
    const w = world(t, { scripts: { build: [broken, async (turn) => { turn.usual(); await turnOn() }] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([red, home]))
    const id = await studio.create('habits')
    // The cloud model has finished its work, so the work counts, but it gets nothing more.
    const turnOn = () => studio.act(id, { do: 'settings', settings: withModels([red, home], { localOnly: true }) })
    await agreeUntil(studio, id, isDone)
    assert.equal(w.agent.count('lesson'), 0)
  })
})

describe('limits', { concurrency: 2 }, () => {
  test('a cost limit pauses before the next job, with finished work saved, and continuing allows the same again', async (t) => {
    const w = world(t, { parts: 2 })
    const studio = await opened(w)
    await studio.setDefaults(withModels([red], { limits: { costUsd: 0.65, minutes: null, attempts: 3 } }))
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isWaitingFor('limit'))
    assert.deepEqual([w.agent.calls.length, state.tasks.map(({ status }) => status), state.running], [7, ['done', 'waiting'], false])
    assert.match(state.waiting?.for === 'limit' ? state.waiting.detail : '', /\$0\.65.*Everything finished is saved/)
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
  })

  test('a time limit cuts the job short, and that is not held against the model', async (t) => {
    const slow: Script = async ({ job }) => { await wait(job.timeLimitMs); return { outcome: 'timed-out', detail: 'too slow' } }
    const w = world(t, { scripts: { questions: [slow] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([red], { limits: { costUsd: null, minutes: 0.001, attempts: 1 } }))
    const id = await studio.create('habits')
    await until(studio, id, isWaitingFor('limit'))
    assert.ok(w.agent.calls[0]!.job.timeLimitMs <= 60)
    await studio.act(id, { do: 'settings', settings: withModels([red]) })
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isWaitingFor('answer'))
    assert.doesNotMatch(w.agent.calls[1]!.prompt, /last try/)
  })

  test('a job never waits longer than an hour, whatever the limits say', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    await agreeUntil(studio, await studio.create('habits'), isDone)
    for (const { kind, job } of w.agent.calls) assert.equal(job.timeLimitMs, (kind === 'build' ? 60 : 20) * 60_000)
  })
})

describe('stopping', { concurrency: 2 }, () => {
  test('a pause ends the job at once, counts its cost and not the attempt, and continuing starts it again', async (t) => {
    const w = world(t, { scripts: { build: [endless] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isBuilding(w))
    const startedAt = performance.now()
    await studio.act(id, { do: 'pause' })
    const paused = await until(studio, id, ({ costUsd }) => (costUsd ?? 0) > 1)
    assert.ok(performance.now() - startedAt < 2_000)
    assert.deepEqual([paused.running, paused.doing, paused.waiting], [false, null, null])
    await wait(100)
    assert.equal(w.agent.count('build'), 1)
    await studio.act(id, { do: 'continue' })
    const state = await until(studio, id, isDone)
    assert.equal(state.tasks[0]!.evidence!.builtBy.attempts, 1)
  })

  test('a pause during the checks throws their results away and keeps the work', async (t) => {
    const blueprint = fakeBlueprint()
    const { run } = blueprint.checks
    const isChecking = Promise.withResolvers<void>()
    let runs = 0
    blueprint.checks.run = async (request, onResult, signal) => {
      if (++runs === 1) {
        assert.equal(signal!.aborted, false)
        isChecking.resolve()
        await new Promise((resolve) => signal!.addEventListener('abort', resolve, { once: true }))
      }
      return run(request, onResult, signal) // Says that all is well, although it was cut short.
    }
    const w = world(t, { blueprint })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await Promise.race([agreeUntil(studio, id, isDone), isChecking.promise])
    await studio.act(id, { do: 'pause' })
    const paused = await until(studio, id, ({ doing }) => doing === null)
    assert.equal(paused.tasks[0]!.evidence, null)
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.deepEqual([w.agent.count('build'), runs], [1, 2])
  })

  test('a pause right before the checks never starts them, and leaves no copies behind', async (t) => {
    const blueprint = fakeBlueprint()
    const { confirmFailing } = blueprint.checks
    const w = world(t, { blueprint })
    const signals: boolean[] = []
    blueprint.checks.confirmFailing = (request, signal) => (signals.push(signal!.aborted), confirmFailing(request, signal))
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, () => w.agent.count('tests') === 1)
    // The copy for the checks is being made from here on, so some of these pauses come in the middle of that.
    for (let ms = 0; ms < 160; ms += 40) {
      await wait(ms)
      await studio.act(id, { do: 'pause' })
      const left = () => readdirSync(join(w.root, 'home/work', id)).filter((path) => /^(check|evidence|job|install)-\d+$/.test(path))
      for (let tries = 0; left().length > 0 && tries < 100; tries++) await wait(20)
      assert.deepEqual(left(), [])
      await studio.act(id, { do: 'continue' })
    }
    await until(studio, id, isDone)
    assert.ok(signals.every((aborted) => !aborted))
  })

  test('closing ends everything within seconds, leaves only the packages behind, and the next start goes on', async (t) => {
    const w = world(t, { scripts: { build: [endless] } })
    const first = await opened(w)
    const id = await first.create('habits')
    await agreeUntil(first, id, isBuilding(w))
    const startedAt = performance.now()
    await first.close()
    assert.ok(performance.now() - startedAt < 2_000)
    assert.deepEqual(filesIn(join(w.root, 'home/work', id)).filter((path) => !path.includes('/')), ['packages'])
    await assert.rejects(first.act(id, { do: 'pause' }))
    const second = await opened(w)
    const state = await until(second, id, isDone)
    assert.deepEqual([state.tasks[0]!.evidence!.builtBy.attempts, w.agent.count('tests')], [1, 1])
  })
})
