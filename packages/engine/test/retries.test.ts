import assert from 'node:assert/strict'
import { existsSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { toYaml, type CheckResult, type TaskEvidence } from '@studio/project'
import { agreeUntil, choice, fakeBlueprint, gitIn, isDone, isWaitingFor, opened, until, withModels, world, type Script } from './fixture.ts'
import { direction, look } from './samples.ts'

const broken: Script = ({ write }) => write('src/features/part-1/index.ts', '// works R1.1;\nBROKEN on purpose\n')
const says = (outcome: 'crashed' | 'agent-error' | 'needs-sign-in' | 'timed-out', detail: string): Script => () => ({ outcome, detail })
const resultOf = (root: string, id: string, task: string): TaskEvidence => JSON.parse(readFileSync(join(root, 'projects', id, 'studio/evidence', task, 'result.json'), 'utf8'))

describe('when something goes wrong', { concurrency: 2 }, () => {
  test('a refused build is tried again with the exact failures and the files it left, and teaches something', async (t) => {
    let found = ''
    const w = world(t, { scripts: { build: [broken, ({ read, usual, copy }) => { found = `${read('src/features/part-1/index.ts')}|${gitIn(copy, 'status', '--porcelain')}`; usual() }] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const [first, second] = w.agent.calls.filter(({ kind }) => kind === 'build')
    assert.doesNotMatch(first!.prompt, /last try/)
    assert.ok(second!.prompt.includes('code: src/features/part-1/index.ts:2 BROKEN on purpose'))
    assert.match(found, /BROKEN on purpose\n\|\?\? src\/features\//, 'the work is there, as open changes')
    assert.equal(resultOf(w.root, id, 'T1').builtBy.attempts, 2)
    assert.deepEqual(w.knowledge.lessons.map(({ title, app, check, model, libraries }) => [title, app, check, model, libraries]), [['Say it plainly', id, 'code', 'red', { next: 16 }]])
    const lesson = w.agent.calls.find(({ kind }) => kind === 'lesson')!
    assert.match(lesson.prompt, /BROKEN on purpose[^]*-BROKEN on purpose/, 'the failure and the change that fixed it')
    assert.deepEqual(w.knowledge.usedHints.filter(([ids]) => ids.length > 0).map(([, passed]) => passed), [true, true, false, true])
    assert.equal(w.knowledge.searches.find(({ text }) => text.includes('BROKEN'))?.job, 'build')
    assert.ok(w.knowledge.searches.every(({ job }) => ['plan', 'tests', 'build'].includes(job)), 'questions, brief and look get none')
  })

  test('the next model starts from a clean copy and knows what was refused', async (t) => {
    let found: string | null = ''
    const w = world(t, { scripts: { build: [broken, ({ read, usual }) => { found = read('src/features/part-1/index.ts'); usual() }] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([choice('red'), choice('blue')], { limits: { costUsd: null, minutes: null, attempts: 1 } }))
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isDone)
    const second = w.agent.calls.filter(({ kind }) => kind === 'build')[1]!
    assert.deepEqual([second.model, found], ['blue', null])
    assert.match(second.prompt, /files of the last try are gone/)
    assert.ok(second.prompt.includes('BROKEN on purpose'))
    assert.deepEqual(resultOf(w.root, id, 'T1').builtBy, { model: 'blue', agentModel: null, attempts: 2 })
    assert.deepEqual(state.sentTo, ['Red Inc.', 'Blue Inc.'])
  })

  test('asks one specific question when every model has failed, goes on with other parts, and passes the answer on', async (t) => {
    const w = world(t, { parts: 2, scripts: { build: [broken, broken] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([choice('red')], { limits: { costUsd: null, minutes: null, attempts: 2 } }))
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, ({ tasks, running }) => tasks[1]?.status === 'done' && !running)
    assert.ok(state.waiting?.for === 'help')
    assert.deepEqual([state.waiting.task, state.waiting.choices, state.step], ['T1', ['Try again', 'Write its tests again'], 'building'])
    assert.match(state.waiting.question, /“Build part 1”.*red \(2 times\)[^]*BROKEN on purpose/)
    await studio.act(id, { do: 'help', answer: 'Leave the purpose out' })
    const done = await until(studio, id, isDone)
    assert.match(w.agent.calls.findLast(({ kind }) => kind === 'build')!.prompt, /What the user added \(from the user\)[^]*Leave the purpose out/)
    assert.equal(done.tasks[0]!.evidence?.builtBy.attempts, 3)
  })

  test('new tests can be the answer, and the old attempts then teach nothing', async (t) => {
    const w = world(t, { parts: 2, scripts: { build: [broken] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([choice('red')], { limits: { costUsd: null, minutes: null, attempts: 1 } }))
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isWaitingFor('help'))
    await studio.act(id, { do: 'help', answer: 'Write its tests again' })
    await until(studio, id, isDone)
    assert.deepEqual([w.agent.count('tests'), w.agent.count('lesson')], [3, 0])
  })

  test('a crash counts as a failed attempt, its files are thrown away, and the failures before it are not forgotten', async (t) => {
    let found: string | null = ''
    const crash: Script = ({ write }) => { write('src/features/part-1/half.ts', 'x'); return { outcome: 'crashed', detail: 'The agent stopped with code 1.' } }
    const w = world(t, { scripts: { build: [broken, crash, ({ read, usual }) => { found = read('src/features/part-1/half.ts'); usual() }] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const third = w.agent.calls.filter(({ kind }) => kind === 'build')[2]!
    assert.equal(found, null)
    assert.match(third.prompt, /stopped with code 1[^]*BROKEN on purpose/)
    assert.equal(resultOf(w.root, id, 'T1').builtBy.attempts, 3)
  })

  test("a provider that's down moves on to the next model, and without one the app waits", async (t) => {
    const w = world(t, { scripts: { questions: [says('agent-error', 'Out of credit'), null, says('agent-error', 'Overloaded'), says('agent-error', 'Overloaded too')] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([choice('red'), choice('blue')]))
    const id = await studio.create('habits')
    await until(studio, id, isWaitingFor('answer'))
    assert.deepEqual(w.agent.calls.map(({ model }) => model), ['red', 'blue'])
    await studio.act(id, { do: 'answer', answer: 'Me' })
    const state = await until(studio, id, isWaitingFor('problem'))
    assert.deepEqual([state.waiting, state.running], [{ for: 'problem', detail: 'red: Overloaded\nblue: Overloaded too' }, false])
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isWaitingFor('brief'))
  })

  test('a missing sign-in pauses and says so, and an agent that is not installed is only skipped', async (t) => {
    const w = world(t, { scripts: { questions: [() => { throw new Error('Red needs a program that isn\'t installed.') }, says('needs-sign-in', 'Run: studio signin blue')] } })
    const studio = await opened(w)
    await studio.setDefaults(withModels([choice('red'), choice('blue')]))
    const id = await studio.create('habits')
    const state = await until(studio, id, ({ waiting }) => waiting)
    assert.deepEqual(state.waiting, { for: 'sign-in', detail: 'blue: Run: studio signin blue' })
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isWaitingFor('answer'))
  })

  test('a file in the wrong form goes back with the problems, three times at most', async (t) => {
    const found: (string | null)[] = []
    const wrong: Script = ({ write, read }) => { found.push(read('question.yaml')); write('question.yaml', 'done: false\ntopic: weather\n') }
    const w = world(t, { scripts: { questions: [wrong, wrong, () => {}] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const state = await until(studio, id, isWaitingFor('problem'))
    assert.equal(w.agent.count('questions'), 3)
    assert.match(w.agent.calls[1]!.prompt, /Why the last try was refused[^]*question\.yaml: topic: /)
    assert.deepEqual(found, [null, 'done: false\ntopic: weather\n'], 'it can go on from its own file')
    assert.match(state.waiting?.for === 'problem' ? state.waiting.detail : '', /red \(3 times\)/)
  })

  test('an app that stopped keeps its approved brief when Studio is started again, and goes on from there', async (t) => {
    const useless: Script = ({ write }) => write('look.yaml', 'directions: []\n')
    const w = world(t, { scripts: { look: [useless, useless, useless] } })
    const before = await opened(w)
    const id = await before.create('habits')
    const stopped = await agreeUntil(before, id, isWaitingFor('problem'))
    assert.equal(stopped.step, 'look')
    const counts = () => (['questions', 'brief', 'look'] as const).map(w.agent.count)
    const asked = counts()
    await before.close()

    const studio = await opened(w)
    const again = studio.app(id)!
    assert.deepEqual([again.step, again.waiting, again.brief, again.conversation], ['look', stopped.waiting, stopped.brief, stopped.conversation])
    assert.deepEqual(counts(), asked, 'nothing starts before the user says so')
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isWaitingFor('look'))
    assert.deepEqual(counts(), [asked[0], asked[1], asked[2]! + 1])
    assert.ok(w.agent.calls.at(-1)!.prompt.includes(stopped.brief!.summary))
  })

  test('a file behind a link is never read, whatever it leads to', async (t) => {
    const w = world(t, { scripts: { questions: [({ copy, write }) => { write('real.yaml', 'done: true\n'); symlinkSync(join(copy, 'real.yaml'), join(copy, 'question.yaml')) }] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await until(studio, id, isWaitingFor('answer'))
    assert.match(w.agent.calls[1]!.prompt, /question\.yaml is a link/)
  })

  test('the user never sees a look, a brief or a question that breaks the rules', async (t) => {
    const same: Script = ({ write }) => write('question.yaml', 'done: false\ntopic: audience\nquestion: who will USE it\nchoices: []\nsuggestion: x\n')
    const invisible: Script = ({ write }) => write('look.yaml', toYaml({ ...look(), directions: [direction('Calm'), direction('Fog', { colors: { ...direction('x').colors, surface: '#707070', text: '#ffffff' } })] }))
    const w = world(t, { parts: 2, scripts: { questions: [null, same], look: [invisible] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const seen: string[] = []
    studio.onChange(() => { const { look } = studio.app(id)!; if (look) seen.push(...look.proposal.directions.map(({ name }) => name)) })
    await agreeUntil(studio, id, ({ tasks }) => tasks.length > 0)
    assert.match(w.agent.calls[2]!.prompt, /asked already/)
    assert.match(w.agent.calls.filter(({ kind }) => kind === 'look')[1]!.prompt, /Fog: text on background has a contrast of 1\.0/)
    assert.ok(!seen.includes('Fog'))
  })

  test('a plan that leaves something out goes back before anything is built', async (t) => {
    const short: Script = ({ write, usual, read }) => { usual(); write('plan.yaml', read('plan.yaml')!.replace(/ {2}- id: T2[^]*/, '')) }
    const w = world(t, { parts: 2, scripts: { plan: [short] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, ({ tasks }) => tasks.length > 0)
    assert.match(w.agent.calls.filter(({ kind }) => kind === 'plan')[1]!.prompt, /R2\.1 is in no task/)
    assert.equal(state.tasks.length, 2)
  })

  test('tests that pass with nothing built are refused, and so are tests that leave a criterion out', async (t) => {
    const useless: Script = ({ write }) => write('tests/acceptance/R1.spec.ts', "test('R1.1: USELESS')")
    const empty: Script = ({ write }) => write('tests/acceptance/R1.spec.ts', "test('it works')")
    const w = world(t, { scripts: { tests: [useless, empty] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const jobs = w.agent.calls.filter(({ kind }) => kind === 'tests')
    assert.match(jobs[1]!.prompt, /passes although nothing is built/)
    assert.match(jobs[2]!.prompt, /There is no test for R1\.1/)
  })

  test('a check that passes the second time without any change teaches nothing', async (t) => {
    const blueprint = fakeBlueprint()
    const { run } = blueprint.checks
    let first = true
    blueprint.checks.run = async (...given) => {
      const results = await run(...given)
      if (!first) return results
      first = false
      return { ...results, checks: results.checks.map((each): CheckResult => (each.check === 'acceptance' ? { ...each, outcome: 'failed', failures: ['R1.1: took too long'] } : each)) }
    }
    const w = world(t, { blueprint, scripts: { build: [null, () => {}] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    assert.deepEqual([w.agent.count('build'), w.agent.count('lesson'), w.knowledge.lessons.length], [2, 0, 0])
  })

  test('a lesson that is refused twice, or a job for it that fails, changes nothing about the finished part', async (t) => {
    const w = world(t, { parts: 2, scripts: { build: [broken, null, ({ write }) => write('src/features/part-2/index.ts', 'BROKEN'), null], lesson: [null, null, says('crashed', 'gone'), says('crashed', 'gone')] } })
    w.knowledge.save = () => ({ refused: 'It names the app.' })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isDone)
    assert.equal(w.agent.count('lesson'), 4)
    assert.match(w.agent.calls.filter(({ kind }) => kind === 'lesson')[1]!.prompt, /It names the app/)
    assert.ok(state.tasks.every(({ status }) => status === 'done'))
  })

  test('checks that break down hold the app, and the work waits for them', async (t) => {
    const blueprint = fakeBlueprint()
    const { run } = blueprint.checks
    let isDown = true
    blueprint.checks.run = (...given) => (isDown ? Promise.reject(new Error('The browser is missing.')) : run(...given))
    const w = world(t, { blueprint })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isWaitingFor('problem'))
    assert.match(state.waiting?.for === 'problem' ? state.waiting.detail : '', /The browser is missing/)
    isDown = false
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.equal(w.agent.count('build'), 1, 'nothing was built twice')
    assert.ok(!existsSync(join(w.root, 'home/work', id, 'job-1')))
  })
})
