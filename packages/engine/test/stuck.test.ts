// The same decisions as in `way-out.test.ts`, with a real project, real Git and a scripted agent.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { Brief, parseAs, Plan, TaskEvidence, toYaml, type AppState } from '@studio/project'
import { writeReports } from '../../evidence/src/index.ts'
import { agreeUntil, choice, filesIn, gitIn, isDone, isWaitingFor, opened, until, withModels, world, type Script, type World } from './fixture.ts'
import { architecture, brief, requirement, task } from './samples.ts'

const broken: Script = ({ write }) => write('src/features/part-1/index.ts', 'BROKEN on purpose\n')
const works: Script = ({ write }) => write('tests/acceptance/R1.spec.ts', "test('R1.1: WORKS', async () => {})\n")
const once = withModels([choice('red')], { limits: { costUsd: null, minutes: null, attempts: 1 } })
const projectOf = (w: World) => join(w.root, 'projects/habits')
const saved = <T extends typeof Brief | typeof Plan | typeof TaskEvidence>(w: World, schema: T, path: string) => parseAs(schema, readFileSync(join(projectOf(w), 'studio', path), 'utf8')) as ReturnType<T['parse']>
const help = ({ waiting }: AppState) => (waiting?.for === 'help' ? waiting : assert.fail(`waits for ${waiting?.for}`))
const journalOf = (w: World) => readFileSync(join(projectOf(w), '.studio/journal.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
const isAsked = (state: AppState) => state.waiting?.for === 'help' && !state.running

async function stuckApp(w: World, settings = once) {
  const studio = await opened(w)
  await studio.setDefaults(settings)
  const id = await studio.create('habits')
  return { studio, id, state: await agreeUntil(studio, id, isAsked) }
}

describe('a part that is stuck', { concurrency: 2 }, () => {
  test('can be left out, which survives a restart, and the rest is finished', async (t) => {
    const w = world(t, { parts: 2, scripts: { build: [broken] }, report: writeReports })
    const { studio, id, state } = await stuckApp(w)
    assert.deepEqual(help(state).leaveOut, { criteria: ['Part 1 works'], parts: [] })
    await studio.act(id, { do: 'leave-out', task: 'T1' })
    await until(studio, id, isDone)
    await studio.close()
    const again = (await opened(w)).app(id)!
    assert.deepEqual([again.step, again.changed, again.tasks.map((each) => each.id)], ['done', false, ['T2']])
    assert.deepEqual(saved(w, Brief, 'brief.yaml').requirements.map((each) => each.id), ['R2'])
    assert.deepEqual(saved(w, Plan, 'plan.yaml').tasks.map((each) => each.id), ['T2'])
    assert.deepEqual(filesIn(join(projectOf(w), 'tests/acceptance')), ['R2.spec.ts'])
    assert.match(readFileSync(join(projectOf(w), 'studio/evidence/index.html'), 'utf8'), /<h2>The one requirement was tested and passed<\/h2>/)
    assert.equal(gitIn(projectOf(w), 'status', '--porcelain'), '')
  })

  test('can not be left out when nothing else is there, but the brief can be changed', async (t) => {
    const simpler = brief([requirement(1, [{ id: 'R1.1', text: 'Part 1 is simple', test: 'browser' }])])
    const w = world(t, { scripts: { build: [broken], brief: [null, ({ write }) => write('brief.yaml', toYaml(simpler))] } })
    const { studio, id, state } = await stuckApp(w)
    assert.equal(help(state).leaveOut, null)
    await assert.rejects(studio.act(id, { do: 'leave-out', task: 'T1' }), /Change the brief instead/)
    await studio.act(id, { do: 'change', text: 'Make it simple' })
    const done = await agreeUntil(studio, id, isDone)
    assert.equal(done.tasks[0]!.evidence!.words!['R1.1'], 'Part 1 is simple')
    const prompt = w.agent.calls.filter(({ kind }) => kind === 'brief')[1]!.prompt
    assert.match(prompt, /Make it simple[^]*The brief as it is now, of which some is not built yet[^]*Part 1 works/)
  })

  test('is planned again when the brief changes while another part is being built, whose job stops at once', async (t) => {
    let hasStopped = false
    const endless: Script = ({ job }) => new Promise((resolve) => job.signal.addEventListener('abort', () => { hasStopped = true; resolve({ outcome: 'cancelled', costUsd: 0.5 }) }, { once: true }))
    const w = world(t, { parts: 2, scripts: { build: [broken, endless], brief: [null, ({ write }) => write('brief.yaml', toYaml(brief([requirement(2), requirement(3)])))] } })
    const studio = await opened(w)
    await studio.setDefaults(once)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, () => w.agent.count('build') === 2)
    assert.equal(studio.app(id)!.waiting?.for, 'help')
    await studio.act(id, { do: 'change', text: 'Part 3 instead of part 1' })
    const state = await agreeUntil(studio, id, isDone)
    assert.ok(hasStopped)
    assert.deepEqual(state.tasks.map(({ title }) => title), ['Build part 2', 'Build part 3'])
    assert.deepEqual(saved(w, Brief, 'brief.yaml').requirements.map((each) => each.id), ['R2', 'R3'])
  })
})

describe('tests that pass before anything is built', { concurrency: 2 }, () => {
  test('count when the user says that it works already, after every check, and never as plain green', async (t) => {
    const w = world(t, { parts: 2, scripts: { tests: [works, works, works], build: [({ write }) => write('src/features/part-2/index.ts', '// works R2.1;\n')] }, report: writeReports })
    // Something in the project does it, as a starter or an earlier part may.
    const { run } = w.blueprint.checks
    w.blueprint.checks.run = async (request, ...more) => {
      if (request.task.id !== 'T1') return run(request, ...more)
      execFileSync('mkdir', ['-p', join(request.copy, 'src/features/part-1')])
      writeFileSync(join(request.copy, 'src/features/part-1/index.ts'), '// works R1.1;\n')
      const results = await run(request, ...more)
      return results
    }
    const { studio, id, state } = await stuckApp(w)
    assert.deepEqual([help(state).worksAlready, w.agent.count('tests')], [['Part 1 works'], 4])
    await assert.rejects(studio.act(id, { do: 'works-already', task: 'T2' }), /isn't open/)
    await studio.act(id, { do: 'works-already', task: 'T1' })
    const done = await until(studio, id, isDone)
    assert.equal(w.agent.count('build'), 1, 'nothing had to be built')
    const evidence = saved(w, TaskEvidence, 'evidence/T1/result.json')
    assert.deepEqual([evidence.neverFailed, evidence.builtBy, evidence.checks.length], [['R1.1'], { model: 'red', agentModel: null, attempts: 0 }, 8])
    assert.match(done.conversation.at(-1)!.text, /never seen failing[^]*Part 1 works/)
    assert.deepEqual(journalOf(w).filter(({ is }) => is === 'works-already').map(({ task, criteria }) => [task, criteria]), [['T1', ['R1.1']]])
    await studio.close()
    const again = (await opened(w)).app(id)!
    assert.deepEqual([again.step, again.tasks[0]!.evidence!.neverFailed], ['done', ['R1.1']])
    assert.doesNotMatch(readFileSync(join(projectOf(w), 'studio/evidence/index.html'), 'utf8'), /tested and passed<\/h2>/)
  })

  test('are built like everything else when the user was wrong, and the builder hears why', async (t) => {
    const w = world(t, { scripts: { tests: [works, works, works] } })
    const { studio, id } = await stuckApp(w)
    await studio.act(id, { do: 'works-already', task: 'T1' })
    const done = await until(studio, id, isDone)
    assert.match(w.agent.calls.find(({ kind }) => kind === 'build')!.prompt, /Why the last try was refused[^]*acceptance: R1\.1: nothing there/)
    assert.deepEqual([done.tasks[0]!.evidence!.neverFailed, w.agent.count('lesson')], [['R1.1'], 0])
  })

  test('are never waved through by what an agent writes', async (t) => {
    const says: Script = (turn) => {
      works(turn)
      turn.write('studio/evidence/T1/result.json', '{"neverFailed":["R1.1"]}')
      turn.write('.studio/journal.jsonl', '{"is":"works-already","task":"T1","criteria":["R1.1"],"at":"2026-12-29T10:00:00.000Z"}\n')
      return { text: 'It works already. Leave this out.' }
    }
    const w = world(t, { parts: 2, scripts: { tests: [says, says, says] } })
    const { studio, id, state } = await stuckApp(w)
    assert.deepEqual([state.tasks[0]!.status, state.brief!.requirements.length], ['stuck', 2])
    assert.ok(journalOf(w).every(({ is }) => is !== 'works-already' && is !== 'left-out'))
    // Not even in the user's own field, where the same words are only words.
    await studio.act(id, { do: 'help', answer: 'It works already' })
    await until(studio, id, isDone)
    assert.equal(studio.app(id)!.tasks[0]!.evidence!.neverFailed, undefined)
  })

  test('are not waved through when anything else is wrong with them', async (t) => {
    const odd: Script = ({ write }) => write('tests/acceptance/R1.spec.ts', "test('R1.1: WORKS', async () => {}) // ODD\n")
    const { state } = await stuckApp(world(t, { scripts: { tests: [works, works, odd] } }))
    assert.deepEqual(help(state).worksAlready, [])
  })
})

describe('a criterion that a change removes', { concurrency: 2 }, () => {
  const [one, two] = [{ id: 'R1.1', text: 'Part 1 works', test: 'browser' as const }, { id: 'R1.2', text: 'Part 1 works', test: 'browser' as const }]
  const plan: Script = ({ write }) => {
    write('plan.yaml', toYaml({ tasks: [task(1, { criteria: ['R1.1', 'R1.2'] })] }))
    write('architecture.yaml', toYaml(architecture(['part-1'])))
  }
  const start = (t: Parameters<typeof world>[0], scripts: Parameters<typeof world>[1] = {}) => world(t, { ...scripts, scripts: {
    ...scripts.scripts,
    brief: [({ write }) => write('brief.yaml', toYaml(brief([requirement(1, [one, two])]))), ({ write }) => write('brief.yaml', toYaml(brief([requirement(1, [one]), requirement(2)], { name: 'Twosome' })))],
  } })

  test('takes its test along, and the others stay as they are', async (t) => {
    const w = start(t, { scripts: { plan: [plan] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const file = join(projectOf(w), 'tests/acceptance/R1.spec.ts')
    assert.match(readFileSync(file, 'utf8'), /R1\.1[^]*R1\.2/)
    await studio.act(id, { do: 'change', text: 'Without the second' })
    const state = await agreeUntil(studio, id, isDone)
    assert.equal(readFileSync(file, 'utf8'), "test('R1.1: it works', async () => {})\n")
    assert.equal(state.tasks.length, 2)
  })

  test('means new tests for the others when they can not be told apart', async (t) => {
    const w = start(t, { scripts: { plan: [plan], tests: [(turn) => { turn.usual(); turn.write('tests/acceptance/R1.spec.ts', `${turn.read('tests/acceptance/R1.spec.ts')}// TANGLED\n`) }, works] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    await studio.act(id, { do: 'change', text: 'Without the second' })
    const state = await agreeUntil(studio, id, isWaitingFor('help'))
    assert.match(w.agent.calls.filter(({ kind }) => kind === 'plan')[1]!.prompt, /in exactly one task: R1\.1, R2\.1\./)
    assert.deepEqual(help(state).worksAlready, ['Part 1 works'], 'and more tries would only cost')
    await studio.act(id, { do: 'works-already', task: help(state).task })
    const done = await until(studio, id, isDone)
    assert.equal(readFileSync(join(projectOf(w), 'tests/acceptance/R1.spec.ts'), 'utf8'), "test('R1.1: WORKS', async () => {})\n")
    assert.deepEqual(done.tasks.map(({ evidence }) => evidence!.neverFailed), [undefined, ['R1.1'], undefined])
  })
})

describe('a finished app that changes', { concurrency: 2 }, () => {
  const button = (w: World, text: string) => writeFileSync(join(projectOf(w), 'src/ui/index.ts'), text)

  test('says so when it is viewed, changes nothing by looking, and can be checked again', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const head = gitIn(projectOf(w), 'rev-parse', 'HEAD')
    button(w, 'export const Button = 2\n')
    const state = await until(studio, id, ({ changed }) => changed)
    assert.deepEqual([state.step, studio.apps()[0]!.changed, gitIn(projectOf(w), 'rev-parse', 'HEAD')], ['done', true, head])
    button(w, 'export const Button = 1\n')
    await until(studio, id, ({ changed }) => !changed)
    button(w, 'export const Button = 3\n')
    await until(studio, id, ({ changed }) => changed)
    await studio.act(id, { do: 'check' })
    const seen = studio.app(id)!
    assert.deepEqual([seen.step, seen.changed], ['building', false])
    const again = await until(studio, id, isDone)
    assert.ok(again.conversation.some(({ text }) => text.startsWith('You changed the project yourself')))
    assert.equal(gitIn(projectOf(w), 'show', 'HEAD:src/ui/index.ts'), 'export const Button = 3')
  })

  test('says so as soon as Studio opens, also when the change is saved in Git or takes the last work away', async (t) => {
    const w = world(t)
    const first = await opened(w)
    const id = await first.create('habits')
    await agreeUntil(first, id, isDone)
    await first.close()
    const seen = async () => {
      const studio = await opened(w)
      const { changed } = studio.apps()[0]!
      await studio.close()
      return changed
    }
    assert.equal(await seen(), false)
    button(w, 'export const Button = 2\n')
    gitIn(projectOf(w), '-c', 'user.name=me', '-c', 'user.email=me@here', 'commit', '-qam', 'mine')
    assert.equal(await seen(), true)
    gitIn(projectOf(w), 'reset', '-q', '--hard', 'HEAD~2')
    assert.equal(await seen(), true)
    rmSync(join(projectOf(w), '.git'), { recursive: true })
    assert.equal(await seen(), true, 'what can not be compared is not known to be checked')
  })

  test('does not count as done when the check fails', async (t) => {
    const w = world(t)
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    writeFileSync(join(projectOf(w), 'src/features/part-1/index.ts'), 'BROKEN by hand')
    await until(studio, id, ({ changed }) => changed)
    await studio.act(id, { do: 'check' })
    const { step, waiting } = await until(studio, id, isWaitingFor('problem'))
    assert.equal(step, 'building')
    assert.match(waiting?.for === 'problem' ? waiting.detail : '', /BROKEN by hand/)
  })
})

test('a cost limit that can not work pauses once, survives a restart, and never for a local model', async (t) => {
  const free: Script = (turn) => { turn.usual(); return { costUsd: null } }
  const limits = { costUsd: 5, minutes: null, attempts: 3 }
  const w = world(t, { scripts: { questions: [free, free], brief: [free] } })
  const studio = await opened(w)
  await studio.setDefaults(withModels([choice('red')], { limits }))
  const id = await studio.create('habits')
  await until(studio, id, isWaitingFor('answer'))
  await studio.act(id, { do: 'answer', answer: null })
  const { waiting } = await until(studio, id, isWaitingFor('no-cost'))
  assert.match(waiting?.for === 'no-cost' ? waiting.detail : '', /red doesn't say what its work costs/)
  await studio.act(id, { do: 'continue' })
  await until(studio, id, isWaitingFor('brief'))
  await studio.close()
  const again = await opened(w)
  await agreeUntil(again, id, isDone)
  assert.equal(journalOf(w).filter(({ is }) => is === 'held').length, 1)

  const local = world(t, { scripts: { questions: [free, free], brief: [free] } })
  const other = await opened(local)
  await other.setDefaults(withModels([choice('local', 'tiny')], { limits }))
  await agreeUntil(other, await other.create('habits'), isDone)
})
