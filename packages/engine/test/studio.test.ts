import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { ActionError, toYaml, type Action } from '@studio/project'
import { writeReports } from '../../evidence/src/index.ts'
import { openStudio, type Engine } from '../src/index.ts'
import { agreeUntil, choice, fakeBlueprint, fakeKnowledge, filesIn, gitIn, isDone, isWaitingFor, opened, until, withModels, world, type Script } from './fixture.ts'
import { direction, look, settings } from './samples.ts'

const [red, home] = [choice('red'), choice('local', 'tiny')]

describe('Studio', { concurrency: 2 }, () => {
  test('a new app starts with its own settings, so "local only" holds from the very first question', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    await studio.setDefaults(withModels([red]))
    const id = await studio.create('habits', withModels([red, home], { localOnly: true }))
    const state = await agreeUntil(studio, id, isDone)
    assert.deepEqual([...new Set(w.agent.calls.map(({ model }) => model))], ['tiny'])
    assert.equal(w.agent.calls[0]!.kind, 'questions')
    assert.deepEqual([state.sentTo, state.settings.localOnly, studio.defaults().localOnly], [[], true, false])
  })

  test('refuses an app without an idea or with settings that make no sense, and leaves no folder behind', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    await assert.rejects(studio.create('  '), ActionError)
    await assert.rejects(studio.create('habits', withModels([red], { limits: { costUsd: 0, minutes: null, attempts: 3 } })), ActionError)
    assert.deepEqual([studio.apps(), readdirSync(join(w.root, 'projects'))], [[], []])
  })

  test('without a choice of the user, only the first model that is ready gets anything', async (t) => {
    const w = world(t)
    const { models } = w.options
    w.options.models = async () => (await models()).map((each) => (each.id === 'red' ? { ...each, problem: 'Not installed' } : each))
    const studio = await opened(w)
    assert.deepEqual(new Set(Object.values(studio.defaults().models).flat().map(({ model }) => model)), new Set(['blue']))
  })

  test('a step that was saved without a model gets the first one that is ready, and with "local only" never one in the cloud', async (t) => {
    const studio = await opened(world(t))
    const used = () => [...new Set(Object.values(studio.defaults().models).flat().map(({ model }) => model))]
    const none = settings({ models: { questions: [], design: [], planning: [], tests: [], building: [] } })
    await studio.setDefaults(none)
    assert.deepEqual(used(), ['red'])
    await studio.setDefaults({ ...none, models: { ...none.models, building: [choice('blue')] } })
    assert.deepEqual([studio.defaults().models.building[0]!.model, studio.defaults().models.questions[0]!.model], ['blue', 'red'])
    await studio.setDefaults({ ...none, localOnly: true })
    assert.ok(!used().some((model) => model === 'red' || model === 'blue'), used().join())
  })

  test('shows every look at an address of its own while the user picks, and not after that', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isWaitingFor('look'))
    const { look } = await until(studio, id, ({ look }) => look?.pages.length)
    assert.equal(look!.pages.length, 2)
    for (const page of look!.pages) {
      assert.match(page, /^http:\/\/127\.0\.0\.1:\d+\/studio-look\/\d$/)
      assert.equal((await fetch(page)).status, 200)
    }
    await studio.act(id, { do: 'comment-look', text: 'Warmer, please' })
    const again = await until(studio, id, ({ look }) => look?.pages.length && w.agent.count('look') === 2)
    assert.equal((await fetch(again.look!.pages[0]!)).status, 200)
    assert.match(w.agent.calls.findLast(({ kind }) => kind === 'look')!.prompt, /Warmer, please/)
    await agreeUntil(studio, id, isDone)
    assert.deepEqual(studio.app(id)!.look!.pages, [])
    await assert.rejects(fetch(again.look!.pages[0]!))
  })

  test('text that is hard to read is put right without another try, and the user sees which color changed', async (t) => {
    const pale = { ...direction('x').colors, 'text-muted': '#999999', 'on-primary': '#5577CC' }
    const w = world(t, { scripts: { look: [({ write }) => write('look.yaml', toYaml({ ...look(), directions: [direction('Calm'), direction('Pale', { colors: pale })] }))] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const { look: shown } = await agreeUntil(studio, id, isWaitingFor('look'))
    assert.equal(w.agent.count('look'), 1)
    const [muted, onPrimary] = shown!.changed
    assert.deepEqual([shown!.changed.length, muted!.direction, muted!.color, muted!.from, onPrimary!.color], [2, 1, 'text-muted', '#999999', 'on-primary'])
    assert.deepEqual(shown!.proposal.directions.map(({ colors }) => colors), [direction('x').colors, { ...pale, 'text-muted': muted!.to, 'on-primary': onPrimary!.to }])
    await studio.act(id, { do: 'approve-look', direction: 1 })
    await agreeUntil(studio, id, ({ tasks }) => tasks.length > 0)
    assert.deepEqual(studio.app(id)!.look!.changed, shown!.changed)
  })

  test('says so when the looks can’t be shown, and shows them once the user continues', async (t) => {
    const blueprint = fakeBlueprint()
    const { serve } = blueprint
    let isDown = true
    blueprint.serve = (...given) => (isDown ? Promise.reject(new Error('Port taken.')) : serve(...given))
    const w = world(t, { blueprint })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isWaitingFor('look'))
    const { waiting } = await until(studio, id, isWaitingFor('problem'))
    assert.match(waiting?.for === 'problem' ? waiting.detail : '', /looks can't be shown\. Port taken/)
    isDown = false
    await studio.act(id, { do: 'continue' })
    await until(studio, id, ({ look }) => look?.pages.length)
  })

  test('a preview that doesn’t start or breaks never stops the work, and nothing broken is shown', async (t) => {
    const blueprint = fakeBlueprint()
    const { serve } = blueprint
    let looks = 0
    blueprint.serve = (...given) => (looks++ === 0 ? serve(...given) : Promise.reject(new Error('It crashed.')))
    const w = world(t, { blueprint })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isWaitingFor('look'))
    await until(studio, id, ({ look }) => look?.pages.length)
    const state = await agreeUntil(studio, id, isDone)
    assert.equal(state.preview, null)
  })

  test('the report says that everything passed, after a first version and after a change', async (t) => {
    const w = world(t, { parts: 2, report: writeReports })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const folder = join(w.root, 'projects', id)
    const page = (path = 'index.html') => readFileSync(join(folder, 'studio/evidence', path), 'utf8')
    const proven = (task: string) => gitIn(folder, 'log', '-1', '--format=%H', '--', `studio/evidence/${task}/result.json`).slice(0, 12)
    assert.match(page(), /<h2>All 2 requirements were tested and passed<\/h2>/)
    assert.ok(page().includes(proven('T2')))
    assert.deepEqual(gitIn(folder, 'show', '--name-only', '--format=%s').split('\n').filter(Boolean), ['Write the reports', 'studio/evidence/T1/index.html', 'studio/evidence/T2/index.html', 'studio/evidence/index.html'])

    await studio.act(id, { do: 'change', text: 'Also part 3' })
    await agreeUntil(studio, id, isDone)
    assert.match(page(), /<h2>All 3 requirements were tested and passed<\/h2>/)
    assert.ok(page().includes(proven('T3')))
    assert.match(page('T3/index.html'), /Everything this task had to do was tested and passed/)
    assert.equal(gitIn(folder, 'status', '--porcelain'), '')
  })

  test('reports that can’t be written are mentioned, the app is still done, and no old page keeps saying that all is well', async (t) => {
    let isFull = false
    const w = world(t, { report: (project) => (isFull ? Promise.reject(new Error('No space left.')) : writeReports(project)) })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const pages = () => filesIn(join(w.root, 'projects', id, 'studio/evidence')).filter((path) => path.endsWith('.html')).toSorted()
    assert.deepEqual(pages(), ['T1/index.html', 'index.html'])
    isFull = true
    await studio.act(id, { do: 'change', text: 'Also part 2' })
    const { conversation } = await agreeUntil(studio, id, isDone)
    assert.ok(conversation.some(({ text }) => text.includes('No space left')))
    assert.deepEqual(pages(), [])
  })

  test('works on one app at a time, and someone who answers questions never waits for another app’s building', async (t) => {
    let [now, most] = [0, 0]
    const reached = Promise.withResolvers<void>()
    const proceed = Promise.withResolvers<void>()
    const w = world(t, { parts: 2, scripts: { build: [async (turn) => { reached.resolve(); await proceed.promise; turn.usual() }] } })
    const { agent } = w.options
    w.options.agent = async (...given) => {
      most = Math.max(most, ++now)
      return agent(...given).finally(() => now--)
    }
    const studio = await opened(w)
    const first = await studio.create('habits')
    const firstDone = agreeUntil(studio, first, isDone)
    await reached.promise
    const second = await studio.create('habits')
    assert.equal(second, 'habits-2')
    assert.equal(studio.app(second)!.doing, 'Waiting for its turn')
    proceed.resolve()
    await until(studio, second, isWaitingFor('answer'))
    assert.equal(studio.app(first)!.tasks[0]!.status, 'checking', 'the question came before the rest of the first app')
    await Promise.all([firstDone, agreeUntil(studio, second, isDone)])
    assert.equal(most, 1)
    assert.deepEqual(studio.apps().map(({ id, step }) => [id, step]), [['habits', 'done'], ['habits-2', 'done']])
  })

  test('a stop is shown at once, although another app has its turn next', async (t) => {
    const proceed = Promise.withResolvers<void>()
    const useless: Script = () => {}
    const w = world(t, { scripts: { questions: [useless, useless, useless, async ({ usual }) => { await proceed.promise; usual() }] } })
    const studio = await opened(w)
    const first = await studio.create('habits')
    // Created while the last try still runs, so that it's the one who waits longest.
    await until(studio, first, ({ doing }) => doing?.endsWith('try 3'))
    const second = await studio.create('rota')
    await until(studio, second, ({ doing }) => doing?.includes('with red'))
    const { waiting } = studio.app(first)!
    proceed.resolve()
    assert.equal(waiting?.for, 'problem')
    await until(studio, second, isWaitingFor('answer'))
  })

  test('a second Studio in the same folder is refused until the first has closed', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    const projects = join(w.root, 'elsewhere')
    await assert.rejects(openStudio({ ...w.options, projects }), { name: 'AlreadyRunning', message: /running already/ })
    assert.ok(!existsSync(projects), 'it left a folder behind')
    await studio.close()
    await (await opened(w)).close()
  })

  test('a damaged journal is shown with what to do, touched by nothing, and doesn’t disturb other apps', async (t) => {
    const w = world(t)
    const first = await opened(w)
    for (const idea of ['habits', 'recipes', 'moved away']) await until(first, await first.create(idea), isWaitingFor('answer'))
    await first.close()
    const journal = join(w.root, 'projects/habits/.studio/journal.jsonl')
    appendFileSync(journal, 'garbage\n{"is":"reported","commit":null,"problem":null}\n')
    const damaged = readFileSync(journal, 'utf8')
    renameSync(join(w.root, 'projects/moved-away'), join(w.root, 'moved'))

    const second = await opened(w)
    assert.deepEqual(second.apps().map(({ id }) => id), ['habits', 'recipes'])
    const { waiting, step } = second.app('habits')!
    assert.match(waiting?.for === 'problem' ? waiting.detail : '', /damaged in line \d+/)
    assert.equal(second.switches('habits'), undefined, 'nobody knows them now')
    assert.notEqual(step, 'done')
    await assert.rejects(second.act('habits', { do: 'continue' }), ActionError)
    await agreeUntil(second, 'recipes', isDone)
    assert.equal(readFileSync(journal, 'utf8'), damaged)
    await second.close()

    renameSync(join(w.root, 'moved'), join(w.root, 'projects/moved-away'))
    assert.equal((await opened(w)).apps().length, 3, 'an app that was away is back')
  })

  test('never gives an app the id of another one, also when that one’s folder is gone', async (t) => {
    const w = world(t)
    const first = await opened(w)
    assert.equal(await first.create('habits'), 'habits')
    await first.close()
    rmSync(join(w.root, 'projects/habits'), { recursive: true })
    const second = await opened(w)
    assert.deepEqual(second.apps(), [])
    assert.equal(await second.create('habits'), 'habits-2')
    await second.close()
    rmSync(join(w.root, 'projects'), { recursive: true })
    assert.equal(await (await opened(w)).create('habits'), 'habits-3')
  })

  test('never names an app “everyone”, which is what a lesson for all apps says', async (t) => {
    assert.equal(await (await opened(world(t))).create('Everyone'), 'everyone-2')
  })

  test('titles of private lessons stay out of what is committed', async (t) => {
    const hint = (id: string, mayLeave: boolean) => ({ id, kind: 'lesson' as const, title: `Title ${id}`, text: 'Do it well.', mayLeave })
    const w = world(t, { knowledge: fakeKnowledge({ find: () => [hint('private', false), hint('open', true)] }) })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const { tasks } = await agreeUntil(studio, id, isDone)
    assert.deepEqual(tasks[0]!.evidence!.hints, ['Title open'])
    const folder = join(w.root, 'projects', id)
    assert.ok(!gitIn(folder, 'ls-files').split('\n').some((path) => readFileSync(join(folder, path), 'utf8').includes('Title private')))
  })

  test('has an app’s switches written into its lessons once it can answer, and whenever the user changes them', async (t) => {
    const seen: unknown[] = []
    let studio: Engine | undefined
    const w = world(t, { knowledge: fakeKnowledge({ list: () => (seen.push(studio?.switches('habits')), []) }) })
    studio = await opened(w)
    await nextTurn()
    const id = await studio.create('habits')
    assert.equal(seen.length, 1)
    await studio.act(id, { do: 'settings', settings: settings({ localOnly: true, shareLessons: false }) })
    assert.deepEqual(seen[1], { localOnly: true, shareLessons: false })
    await studio.close()
    studio = undefined
    studio = await opened(w)
    await nextTurn()
    assert.deepEqual(seen[2], { localOnly: true, shareLessons: false })
  })

  test('actions that don’t fit the moment change nothing', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    const id = await studio.create('habits')
    await until(studio, id, isWaitingFor('answer'))
    const lines = () => readFileSync(join(w.root, 'projects', id, '.studio/journal.jsonl'), 'utf8')
    const before = lines()
    const wrong: Action[] = [
      { do: 'approve-brief', brief: { requirements: [] } as never }, { do: 'approve-look', direction: 0 }, { do: 'comment-look', text: 'x' }, { do: 'help', answer: 'x' },
      { do: 'change', text: 'x' }, { do: 'continue' }, { do: 'answer', answer: '' }, { do: 'done' } as never,
    ]
    for (const action of wrong) await assert.rejects(studio.act(id, action), ActionError, action.do)
    await assert.rejects(studio.act('unknown', { do: 'pause' }), ActionError)
    assert.equal(lines(), before)
  })

  test('every job fits a local model whose size is unknown', async (t) => {
    const broken: Script = ({ write }) => write('src/features/part-1/index.ts', `${'BROKEN '.repeat(400)}\n`.repeat(30))
    const w = world(t, { contextOf: async () => null, scripts: { build: [broken] } })
    const studio = await opened(w)
    const id = await studio.create('habits', withModels([home]))
    await agreeUntil(studio, id, isDone)
    assert.deepEqual([...new Set(w.agent.calls.map(({ kind }) => kind))].toSorted(), ['brief', 'build', 'lesson', 'look', 'plan', 'questions', 'tests'])
    for (const { kind, prompt } of w.agent.calls) assert.ok(prompt.length <= 12_000, `${kind} has ${prompt.length}`)
    assert.ok(existsSync(join(w.root, 'projects', id, 'studio/evidence/T1/result.json')))
  })
})
