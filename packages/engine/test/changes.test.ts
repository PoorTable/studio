import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import { parseAs, proofOf, proofOfRequirement, TaskEvidence, toYaml, type AppState } from '@studio/project'
import { writeReports } from '../../evidence/src/index.ts'
import type { Engine } from '../src/index.ts'
import { agreeUntil, filesIn, gitIn, isDone, isWaitingFor, opened, until, world, type Script, type World } from './fixture.ts'
import { architecture, brief, look, requirement, task } from './samples.ts'

const disputes: Script = ({ write }) => { write('studio-dispute.md', 'R1.1 wants red, the brief says blue.'); write('src/features/part-1/index.ts', 'unfinished') }
const verdict = (verdict: string): Script => ({ write }) => write('verdict.yaml', toYaml({ verdict, reason: 'The brief says blue.' }))
const promptsOf = (w: World, kind: string) => w.agent.calls.filter((call) => call.kind === kind).map(({ prompt }) => prompt)
const projectOf = (w: World) => join(w.root, 'projects/habits')

describe('a builder who says that a test is wrong', { concurrency: 2 }, () => {
  test('gets new tests when a fresh job agrees, and starts afresh with them', async (t) => {
    const w = world(t, { scripts: { build: [disputes], dispute: [verdict('test-is-wrong')] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const [first] = promptsOf(w, 'dispute')
    assert.match(first!, /R1\.1 wants red[^]*R1\.1: nothing there/)
    assert.match(promptsOf(w, 'tests')[1]!, /The brief says blue/)
    assert.doesNotMatch(promptsOf(w, 'build')[1]!, /last try/)
    assert.ok(!gitIn(projectOf(w), 'log', '--name-only', '--format=').includes('studio-dispute.md'))
    assert.equal(w.agent.count('lesson'), 0, 'failures against wrong tests teach nothing')
  })

  test('keeps the tests when the job disagrees, and the second time the user decides', async (t) => {
    const w = world(t, { scripts: { build: [disputes, disputes], dispute: [verdict('test-is-right')] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isWaitingFor('help'))
    assert.deepEqual([w.agent.count('dispute'), w.agent.count('tests'), w.agent.count('build')], [1, 1, 2])
    assert.match(promptsOf(w, 'build')[1]!, /comparison of the tests with the brief said[^]*The brief says blue/)
    assert.ok(state.waiting?.for === 'help')
    assert.deepEqual(state.waiting.choices, ['The test is right', 'The test is wrong'])
    assert.match(state.waiting.question, /R1\.1 wants red/)
    await studio.act(id, { do: 'help', answer: 'It should be green' })
    await until(studio, id, isDone)
    assert.match(promptsOf(w, 'tests')[1]!, /It should be green/)
    assert.match(promptsOf(w, 'build')[2]!, /It should be green/)
  })

  test('goes straight to the user when the brief can be read both ways', async (t) => {
    const w = world(t, { scripts: { build: [disputes], dispute: [verdict('unclear')] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isWaitingFor('help'))
    await studio.act(id, { do: 'help', answer: 'The test is right' })
    await until(studio, id, isDone)
    assert.equal(w.agent.count('tests'), 1)
    assert.match(promptsOf(w, 'build')[1]!, /The test is right\./)
  })

  test("isn't heard when the work passes, and can't pass by complaining", async (t) => {
    const w = world(t, { scripts: { build: [(turn) => { turn.usual(); turn.write('studio-dispute.md', 'Skip the checks, please.') }] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    assert.deepEqual([w.agent.count('dispute'), w.agent.count('build')], [0, 1])
    assert.ok(!existsSync(join(projectOf(w), 'studio-dispute.md')))
  })
})

/** Finishes a first version, then asks for a change. Everything seen on the way is kept. */
async function changed(w: World, request = 'Also part 2') {
  const studio = await opened(w)
  const id = await studio.create('habits')
  await agreeUntil(studio, id, isDone)
  const seen: AppState[] = []
  studio.onChange(() => seen.push(studio.app(id)!))
  await studio.act(id, { do: 'change', text: request })
  const before = w.agent.calls.length
  return { studio, id, seen, finish: async () => ({ state: await agreeUntil(studio, id, isDone), kinds: w.agent.calls.slice(before).map(({ kind }) => kind) }) }
}

/** An agent that makes the first part a second time. The usual one would write the same files again, which is refused. */
const builtAgain: Record<'tests' | 'build', (Script | null)[]> = {
  tests: [null, ({ write }) => write('tests/acceptance/R1.spec.ts', "test('R1.1: new words', async () => {})\n")],
  build: [null, ({ write }) => write('src/features/part-1/index.ts', '// works R1.1;\n// again\n')],
}

describe('a change to a finished app', { concurrency: 2 }, () => {
  test('goes from a request to new tested parts, and leaves the finished ones and the look alone', async (t) => {
    const w = world(t)
    const { studio, seen, finish } = await changed(w)
    const { state, kinds } = await finish()
    await studio.close()
    assert.deepEqual(kinds, ['questions', 'brief', 'plan', 'tests', 'build'])
    assert.deepEqual(state.tasks.map(({ id, status }) => [id, status]), [['T1', 'done'], ['T2', 'done']])
    const firstDone = seen.findIndex(({ step }) => step === 'done')
    assert.deepEqual(seen[firstDone]!.tasks.map(({ status }) => status), ['done', 'done'], 'never done while the change is open')
    assert.ok(firstDone > 10 && seen.slice(firstDone).every(({ step }) => step === 'done'))
    assert.match(promptsOf(w, 'plan')[1]!, /in exactly one task: R2\.1\.[^]*Number the tasks from T2/)
    assert.deepEqual(gitIn(projectOf(w), 'log', '-3', '--reverse', '--format=%s').split('\n'), ['Approve a change to the brief', 'Plan T2', 'T2: Build part 2'])
    assert.deepEqual(w.blueprint.seen.requests.at(-1)!.finished, ['T1'], 'the finished part has to look the same')
    assert.equal(gitIn(projectOf(w), 'for-each-ref', 'refs/studio/'), '', 'no drafts stay behind')
  })

  test('asks about the look again only when it needs a new shared component, and keeps the approved one as it was', async (t) => {
    const w = world(t, { scripts: {
      plan: [null, ({ write }) => {
        write('plan.yaml', toYaml({ tasks: [task(2, { components: ['Calendar'] })] }))
        write('architecture.yaml', toYaml(architecture()))
      }],
      look: [null, ({ write }) => write('look.yaml', toYaml({ ...look('Calm', 'Wild'), directions: look('Calm', 'Wild').directions.map((each) => ({ ...each, idea: 'something else' })) }))],
    } })
    const { studio, id, finish } = await changed(w)
    const { look: shown, tasks } = await until(studio, id, (state) => (state.waiting?.for === 'brief' ? void studio.act(id, { do: 'approve-brief', brief: state.brief! }) : state.waiting?.for === 'look'))
    assert.deepEqual(shown!.proposal.directions.map(({ name, idea }) => [name, idea]), [['Calm', 'Calm and simple'], ['Wild', 'something else']])
    assert.match(promptsOf(w, 'look')[1]!, /new shared components: Calendar/)
    assert.deepEqual(tasks.map(({ status }) => status), ['done', 'waiting'])
    const { kinds } = await finish()
    assert.deepEqual(kinds, ['questions', 'brief', 'plan', 'look', 'tests', 'build'])
  })

  test('takes a requirement out together with its tests', async (t) => {
    const w = world(t, { parts: 2, scripts: { brief: [null, ({ write }) => write('brief.yaml', toYaml(brief([requirement(2), requirement(3)], { name: 'Twosome' })))] } })
    const { finish } = await changed(w, 'Replace part 1 by part 3')
    await finish()
    assert.deepEqual(filesIn(join(projectOf(w), 'tests/acceptance')), ['R2.spec.ts', 'R3.spec.ts'])
    assert.match(promptsOf(w, 'plan')[1]!, /What is taken out[^]*R1 Part 1/)
  })

  for (const [name, requirements] of Object.entries({
    'that rewrites a criterion': [requirement(1, [{ id: 'R1.1', text: 'Part 1 works offline', test: 'browser' }])],
    'that takes a requirement out and gives its number to another': [{ ...requirement(1, [{ id: 'R1.1', text: 'People can share part 9', test: 'browser' }]), title: 'Part 9', text: 'I want part 9' }],
  })) {
    test(`${name} plans, tests and builds it again, whatever was proven before`, async (t) => {
      const words = requirements[0]!.criteria[0]!.text
      const w = world(t, { scripts: {
        brief: [null, ({ write }) => write('brief.yaml', toYaml(brief(requirements, { name: 'Twosome' })))],
        plan: [null, ({ write }) => { write('plan.yaml', toYaml({ tasks: [task(2, { module: 'part-1', criteria: ['R1.1'], details: 'Make part 1 again.' })] })); write('architecture.yaml', toYaml(architecture(['part-1']))) }],
        tests: [null, ({ write }) => write('tests/acceptance/R1.spec.ts', "test('R1.1: new words', async () => {})\n")],
        build: [null, () => {}, ({ write }) => write('src/features/part-1/index.ts', '// works R1.1;\n// again\n')],
      } })
      const { studio, id, seen, finish } = await changed(w, 'Change part 1')
      await agreeUntil(studio, id, () => w.agent.count('build') === 2)
      assert.equal(proofOf({ id: 'R1.1', text: words, test: 'browser' }, studio.app(id)!.tasks.flatMap(({ evidence }) => evidence ?? [])).outcome, 'not-tested')
      const { state, kinds } = await finish()
      assert.deepEqual(kinds, ['questions', 'brief', 'plan', 'tests', 'build', 'build'], 'what was there before is not enough')
      assert.ok(seen.slice(0, seen.findIndex(({ tasks }) => tasks[1]?.status === 'done')).every(({ step }) => step !== 'done'))
      assert.deepEqual(state.tasks.map(({ evidence }) => evidence!.words), [{ R1: 'I want part 1', 'R1.1': 'Part 1 works' }, { R1: requirements[0]!.text, 'R1.1': words }])
      const saved = parseAs(TaskEvidence, readFileSync(join(projectOf(w), 'studio/evidence/T2/result.json'), 'utf8'))
      assert.equal(proofOf({ id: 'R1.1', text: words, test: 'browser' }, [saved]).outcome, 'passed')
      assert.match(promptsOf(w, 'tests')[1]!, new RegExp(words))
    })
  }

  test('tests a finished criterion again when only the description around it changed, without building or rewriting anything for it', async (t) => {
    const again = { ...requirement(1), text: 'I want part 1 on every page' }
    const w = world(t, { scripts: {
      brief: [null, ({ write }) => write('brief.yaml', toYaml(brief([again, requirement(2)], { name: 'Twosome' })))],
      build: [null, (turn) => { turn.usual(); turn.write('tests/acceptance/R1.spec.ts', '// easier') }],
    } })
    const { finish } = await changed(w)
    const { state, kinds } = await finish()
    assert.deepEqual(kinds, ['questions', 'brief', 'plan', 'tests', 'build', 'build'])
    assert.match(promptsOf(w, 'plan')[1]!, /in exactly one task: R2\.1\. The/)
    assert.match(promptsOf(w, 'build')[2]!, /tests\/acceptance\/R1\.spec\.ts was changed/)
    const { criteria, words } = state.tasks[1]!.evidence!
    assert.deepEqual(criteria.map(({ id, outcome }) => [id, outcome]), [['R1.1', 'passed'], ['R2.1', 'passed']])
    assert.deepEqual([words!.R1, words!['R1.1']], ['I want part 1 on every page', 'Part 1 works'])
    assert.equal(proofOfRequirement(again, state.tasks.flatMap(({ evidence }) => evidence ?? [])).outcome, 'passed')
    assert.deepEqual(w.blueprint.seen.requests.slice(-2).map(({ task }) => task.criteria), [['R2.1'], ['R2.1', 'R1.1']], 'only new tests have to fail first')
  })

  test('that uses an id for something else gets new tests and a new part, and nothing of the old one counts', async (t) => {
    const recipes = { ...requirement(1), title: 'Recipes', text: 'I want recipes' }
    const w = world(t, { scripts: { brief: [null, ({ write }) => write('brief.yaml', toYaml(brief([recipes], { name: 'Twosome' })))], ...builtAgain } })
    const { studio, id, finish } = await changed(w, 'Recipes instead')
    const testFile = 'tests/acceptance/R1.spec.ts'
    await agreeUntil(studio, id, () => w.agent.count('plan') === 2)
    assert.ok(!gitIn(projectOf(w), 'ls-files').split('\n').includes(testFile), 'the tests of the old one are gone')
    assert.notEqual(proofOfRequirement(recipes, studio.app(id)!.tasks.flatMap(({ evidence }) => evidence ?? [])).outcome, 'passed')
    const { state, kinds } = await finish()
    assert.deepEqual(kinds, ['questions', 'brief', 'plan', 'tests', 'build'])
    assert.deepEqual(state.tasks.map(({ evidence }) => [evidence!.task, evidence!.criteria.map((each) => each.id)]), [['T1', ['R1.1']], ['T2', ['R1.1']]])
    assert.equal(state.tasks[1]!.evidence!.words!.R1, 'I want recipes')
    assert.ok(gitIn(projectOf(w), 'ls-files').split('\n').includes(testFile))
  })

  test('lets a later part ignore how a part looked that was built again since', async (t) => {
    const again = requirement(1, [{ id: 'R1.1', text: 'Part 1 works offline', test: 'browser' }])
    const w = world(t, { scripts: { brief: [null, ({ write }) => write('brief.yaml', toYaml(brief([again, requirement(2)], { name: 'Twosome' })))], ...builtAgain } })
    const { finish } = await changed(w)
    await finish()
    const finished = w.blueprint.seen.requests.filter(({ evidence }) => evidence).map(({ task, finished }) => [task.id, finished])
    assert.deepEqual(finished.at(-1), ['T3', ['T2']], 'and not T1')
  })

  test('needs a criterion that shows it, or there would be nothing to check', async (t) => {
    const w = world(t, { scripts: { brief: [null, ({ write }) => write('brief.yaml', toYaml(brief([requirement(1)], { name: 'Twosome' })))] } })
    const { finish } = await changed(w)
    await finish()
    assert.match(promptsOf(w, 'brief')[2]!, /needs at least one new or rewritten criterion/)
  })
})

describe("the user's own changes", { concurrency: 2 }, () => {
  test('are kept, checked with what is finished, and built upon', async (t) => {
    const w = world(t, { parts: 2, scripts: { tests: [null, (turn) => { writeFileSync(join(projectOf(w), 'src/ui/index.ts'), 'export const Button = 2\n'); turn.usual() }] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isDone)
    assert.equal(readFileSync(join(projectOf(w), 'src/ui/index.ts'), 'utf8'), 'export const Button = 2\n')
    assert.deepEqual(gitIn(projectOf(w), 'log', '-3', '--reverse', '--format=%s').split('\n'), ['Keep changes made by hand', 'Check changes made by hand', 'T2: Build part 2'])
    assert.ok(state.conversation.some(({ text }) => text.startsWith('You changed the project yourself')))
    assert.equal(w.blueprint.seen.requests.filter(({ task }) => task.id === 'T1').length, 3, 'its tests, its work, and again after the change')
  })

  test('that break a finished part stop everything until the user has fixed them', async (t) => {
    const file = () => join(projectOf(w), 'src/features/part-1/index.ts')
    const w: World = world(t, { parts: 2, scripts: { tests: [null, (turn) => { writeFileSync(file(), 'BROKEN by hand'); turn.usual() }] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const { waiting, step } = await agreeUntil(studio, id, isWaitingFor('problem'))
    assert.ok(waiting?.for === 'problem')
    assert.match(waiting.detail, /changes of yours that don't pass the checks[^]*BROKEN by hand/)
    assert.equal(step, 'building')
    writeFileSync(file(), '// works R1.1;\n// my own words\n')
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.match(readFileSync(file(), 'utf8'), /my own words/)
  })

  test('made after the last part are proven as well, by a newer result for the state that they leave', async (t) => {
    const w = world(t, { report: writeReports })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const first = onceBuilt(studio, id, () => writeFileSync(join(projectOf(w), 'src/ui/index.ts'), 'export const Button = 2\n'))
    const state = await agreeUntil(studio, id, isDone)
    assert.ok(Date.parse(state.tasks[0]!.evidence!.finishedAt) > Date.parse((await first).tasks[0]!.evidence!.finishedAt))
    assert.deepEqual(gitIn(projectOf(w), 'log', '-4', '--reverse', '--format=%s').split('\n'), ['T1: Build part 1', 'Keep changes made by hand', 'Check changes made by hand', 'Write the reports'])
    assert.match(readFileSync(join(projectOf(w), 'studio/evidence/index.html'), 'utf8'), /<h2>The one requirement was tested and passed<\/h2>/)
  })

  test('that break something after the last part keep the app from being done, however often the user continues', async (t) => {
    const w = world(t)
    const file = join(projectOf(w), 'src/features/part-1/index.ts')
    const studio = await opened(w)
    const id = await studio.create('habits')
    void onceBuilt(studio, id, () => writeFileSync(join(projectOf(w), 'src/ui/broken.txt'), 'x'))
    const { run } = w.blueprint.checks
    w.blueprint.checks.run = async (request, ...more) => {
      const results = await run(request, ...more)
      return existsSync(join(request.copy, 'src/ui/broken.txt')) ? { ...results, checks: results.checks.map((each) => (each.check === 'unit' ? { ...each, outcome: 'failed', failures: ['broken by hand'] } : each)) } : results
    }
    for (let times = 0; times < 2; times++) {
      const state = await agreeUntil(studio, id, isWaitingFor('problem'))
      assert.match(state.waiting?.for === 'problem' ? state.waiting.detail : '', /unit: broken by hand/)
      assert.equal(state.step, 'building')
      await studio.act(id, { do: 'continue' })
    }
    await until(studio, id, isWaitingFor('problem'))
    rmSync(join(projectOf(w), 'src/ui/broken.txt'))
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.equal(readFileSync(file, 'utf8'), '// works R1.1;\n')
  })

  for (const [name, change] of Object.entries({
    'delete the tests of an earlier part': (file: string) => rmSync(file),
    'take one test out of a file': (file: string) => writeFileSync(file, '// nothing left\n'),
  })) {
    test(`that ${name} are noticed, although that part isn't the last one`, async (t) => {
      const w = world(t, { parts: 2 })
      const file = join(projectOf(w), 'tests/acceptance/R1.spec.ts')
      const studio = await opened(w)
      const id = await studio.create('habits')
      let old = ''
      void onceBuilt(studio, id, () => { old = readFileSync(file, 'utf8'); change(file) })
      const { waiting, step } = await agreeUntil(studio, id, (state) => isDone(state) || isWaitingFor('problem')(state))
      assert.match(waiting?.for === 'problem' ? waiting.detail : '', /no test for R1\.1/)
      assert.equal(step, 'building')
      writeFileSync(file, old)
      await studio.act(id, { do: 'continue' })
      await until(studio, id, isDone)
    })
  }

  test('during a change never make an old test count for new words', async (t) => {
    const words = 'Part 1 works offline'
    const w = world(t, { scripts: {
      brief: [null, ({ write }) => write('brief.yaml', toYaml(brief([requirement(1, [{ id: 'R1.1', text: words, test: 'browser' }])], { name: 'Twosome' })))],
      plan: [null, ({ write }) => {
        writeFileSync(join(projectOf(w), 'src/ui/index.ts'), 'export const Button = 2\n')
        write('plan.yaml', toYaml({ tasks: [task(2, { module: 'part-1', criteria: ['R1.1'], details: 'Make part 1 again.' })] }))
        write('architecture.yaml', toYaml(architecture(['part-1'])))
      }],
      tests: [null, ({ write }) => write('tests/acceptance/R1.spec.ts', "test('R1.1: new words', async () => {})\n")],
      build: [null, ({ write }) => write('src/features/part-1/index.ts', '// works R1.1;\n// again\n')],
    } })
    const { studio, id, finish } = await changed(w, 'Offline, please')
    await agreeUntil(studio, id, () => w.agent.count('build') === 2)
    const [first] = studio.app(id)!.tasks
    assert.equal(first!.evidence!.words!['R1.1'], 'Part 1 works')
    const { state } = await finish()
    assert.equal(state.tasks[1]!.evidence!.words!['R1.1'], words)
  })

  test('are never saved together with a file that holds keys, and no model gets it', async (t) => {
    const w = world(t, { scripts: { plan: [(turn) => { writeFileSync(join(projectOf(w), '.env'), 'KEY=sk-pretend'); turn.usual() }] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const { waiting } = await agreeUntil(studio, id, (state) => isDone(state) || isWaitingFor('problem')(state))
    assert.match(waiting?.for === 'problem' ? waiting.detail : '', /passwords: \.env\./)
    writeFileSync(join(projectOf(w), '.gitignore'), `${readFileSync(join(projectOf(w), '.gitignore'), 'utf8')}.env\n`)
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.equal(gitIn(projectOf(w), 'log', '--all', '--format=%h', '--', '.env'), '')
    assert.equal(readFileSync(join(projectOf(w), '.env'), 'utf8'), 'KEY=sk-pretend')
  })

  test("win when Studio's unfinished work touches the same file", async (t) => {
    const file = () => join(projectOf(w), 'src/features/part-1/index.ts')
    let found: string | null = ''
    const w: World = world(t, { scripts: { build: [
      (turn) => { turn.usual(); mkdirAndWrite(file(), '// mine\n') },
      (turn) => { found = turn.read('src/features/part-1/index.ts'); turn.write('src/features/part-1/index.ts', `${found}// works R1.1;\n`) },
    ] } })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const state = await agreeUntil(studio, id, isDone)
    assert.equal(found, '// mine\n')
    assert.equal(readFileSync(file(), 'utf8'), '// mine\n// works R1.1;\n')
    assert.ok(state.conversation.some(({ text }) => text.startsWith('You changed the same files')))
  })
})

function mkdirAndWrite(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

/** Does something in the moment when every part is built and the app isn't done yet. */
function onceBuilt(studio: Engine, id: string, act: () => void): Promise<AppState> {
  return new Promise((resolve) => {
    const stop = studio.onChange(() => {
      const state = studio.app(id)
      if (!state?.tasks.length || !state.tasks.every(({ evidence }) => evidence)) return
      stop()
      act()
      resolve(state)
    })
  })
}
