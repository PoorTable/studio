import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppState } from '@studio/project'
import type { Happening } from '../src/events.ts'
import { nextStep, type Step } from '../src/next.ts'
import { recordOf } from '../src/record.ts'
import { stateOf, type Now } from '../src/view.ts'
import { brief, passed, plan, requirement, settings, task, wordsFor } from './samples.ts'
import { at, evidence, home, isCloud, red, started, story, tried, until } from './story.ts'

const next = (happenings: Happening[]): Step | null => nextStep(recordOf(happenings.map(at)), isCloud)
const NOTHING: Now = { folder: '/app', step: null, since: null, checks: [], preview: null, lookPages: [], broken: null, changed: false }
const state = (happenings: Happening[], now: Partial<Now> = {}): AppState =>
  stateOf(happenings.map(at), { ...NOTHING, ...now }, { isCloud, companyOf: (model) => `${model} inc.`, now: 0 })
const job = (kind: string, id: string | null = null, attempt = 1, model = red) => ({ do: 'job', job: kind, task: id, model, attempt })
const held = (step: Step | null) => (step?.do === 'note' && step.event.is === 'held' ? step.event : assert.fail(`${JSON.stringify(step)} doesn't hold`))
const failure = (kind: 'tests' | 'build' | 'plan' | 'questions', id: string | null, changes = {}) => [started(kind, id), tried(kind, id, { outcome: 'failed', problems: ['it broke'], ...changes })]
const refusal = (id: string, commit: string, dispute: string | null = null): Happening[] => [
  started('build', id), tried('build', id, { draft: commit }), { is: 'work-drafted', task: id, base: 'c4', commit, dispute },
  { is: 'work-refused', task: id, checks: [{ check: 'code', outcome: 'failed', failures: ['a.ts:1'], ms: 1 }], problems: ['code: a.ts:1'], ms: 1 },
]

test('goes from an idea to done in this order', () => {
  const steps = story.map((_, index) => next(story.slice(0, index + 1))).map((step) => {
    if (!step) return '-'
    return step.do === 'job' ? `${step.job}${step.task ?? ''}` : 'task' in step ? `${step.do} ${step.task}` : step.do
  })
  assert.deepEqual(steps.filter((step, index) => step !== steps[index - 1]), [
    'questions', '-', 'questions', 'brief', 'prepare', 'save', '-', 'save-brief', 'save', 'look', '-', 'apply-look', 'save', 'plan', 'save',
    'testsT1', 'confirm-tests T1', 'buildT1', 'check-work T1', 'save', 'testsT2', 'confirm-tests T2', 'buildT2', 'check-work T2', 'save', 'report', 'save', '-',
  ])
})

test('an app is done after the last event of the story, and after none before it', () => {
  story.forEach((_, index) => {
    assert.equal(state(story.slice(0, index + 1)).step === 'done', index === story.length - 1, `after ${index + 1} events, the last is ${story[index]!.is}`)
  })
})

for (const [name, happenings] of Object.entries({
  "a criterion that no test showed": story.map((each) => (each.is === 'task-done' && each.task === 'T2' ? { ...each, evidence: evidence('T2', []) } : each)),
  'a requirement that no task covers': story.map((each) => (each.is === 'look-applied' ? { ...each, brief: brief([requirement(1), requirement(2), requirement(3)]) } : each)),
  "work that isn't in the project's folder yet": story.slice(0, -1),
  "changes by the user that nothing has checked": [...story, { is: 'adopted', commit: 'u1' } as Happening],
  'a lesson that is still being written': story.map((each) => (each.is === 'task-done' && each.task === 'T2' ? { ...each, fixed: { failed: 'a', passed: 'b', problems: [], check: null, model: red } } : each)),
  'a change that was asked for': [...story, { is: 'change-asked', text: 'more' } as Happening],
})) {
  test(`${name} keeps an app from being done`, () => assert.notEqual(state(happenings).step, 'done'))
}

test('says so when every part is built and something still has no proof', () => {
  const short = until('reported').map((each) => (each.is === 'task-done' && each.task === 'T2' ? { ...each, evidence: evidence('T2', []) } : each))
  assert.match(held(next(short)).detail, /R2: Nothing has tested it yet/)
})

test('stops asking after twelve questions', () => {
  const question = story.find((each) => each.is === 'asked')!
  const answered = Array.from({ length: 12 }, () => [question, { is: 'answered', answer: 'x' } as Happening]).flat()
  assert.deepEqual(next([story[0]!, ...answered.slice(0, -2)]), job('questions'))
  assert.deepEqual(next([story[0]!, ...answered]), { do: 'note', event: { is: 'questions-done' } })
  assert.equal(state([story[0]!, ...answered.slice(0, -1)]).waiting?.for, 'answer')
})

test('nothing runs while the user has paused, or while something holds the app', () => {
  const before = until('started', 'T1')
  assert.equal(next([...before, { is: 'paused' }]), null)
  assert.deepEqual(next([...before, { is: 'paused' }, { is: 'continued' }]), job('tests', 'T1'))
  const problem: Happening = { is: 'held', for: 'problem', detail: 'no space', unit: null }
  assert.equal(next([...before, problem]), null)
  assert.deepEqual(state([...before, problem]).waiting, { for: 'problem', detail: 'no space' })
  assert.equal(state([...before, problem]).running, false)
  assert.deepEqual(next([...before, problem, { is: 'continued' }]), job('tests', 'T1'))
})

test('a refused build is tried again, by the next model after that, and then the user is asked', () => {
  const both = { ...settings(), models: { ...settings().models, building: [red, home] }, limits: { costUsd: null, minutes: null, attempts: 2 } }
  const start: Happening[] = [...until('started', 'T1'), { is: 'settings', settings: both }, { is: 'tests-drafted', task: 'T1', base: 'c4', commit: 't1', words: wordsFor(['R1.1']) }, { is: 'tests-confirmed', task: 'T1', ms: 1 }]
  const once = [...start, ...refusal('T1', 'w1')]
  assert.deepEqual(next(once), job('build', 'T1', 2))
  assert.deepEqual(next([...once, ...refusal('T1', 'w2')]), job('build', 'T1', 1, home))
  const byHome = refusal('T1', 'w3').map((each) => ('model' in each ? { ...each, model: home } : each))
  const all = [...once, ...refusal('T1', 'w2'), ...byHome, ...byHome]
  const ask = next(all)
  assert.ok(ask?.do === 'note' && ask.event.is === 'stuck')
  assert.match(ask.event.question, /“Build part 1”.*red \(2 times\) and tiny \(2 times\)[^]*code: a\.ts:1/)
  const stuck = [...all, ask.event]
  assert.deepEqual(next(stuck), job('tests', 'T2'), 'goes on with what does not depend on it')
  assert.deepEqual([state(stuck).waiting?.for, state(stuck).running, state(stuck).tasks[0]!.status], ['help', true, 'stuck'])
  const again: Happening[] = [...stuck, { is: 'helped', task: 'T1', answer: 'Use a list' }]
  assert.deepEqual(next(again), job('build', 'T1', 1))
  assert.deepEqual(recordOf(again.map(at)).tasks[0]!.notes, [{ from: 'user', text: 'Use a list' }])
  assert.deepEqual(next([...stuck, { is: 'helped', task: 'T1', answer: 'Write its tests again' }]), job('tests', 'T1'))
})

test('a part that needs a stuck one waits, and the app is never done with it', () => {
  const chained = until('started', 'T1').map((each) => (each.is === 'planned' ? { ...each, plan: plan([task(1), task(2, { dependsOn: ['T1'] })]) } : each))
  const stuck: Happening[] = [...chained, { is: 'stuck', task: 'T1', about: 'tests', question: '?', choices: [] }]
  assert.equal(next(stuck), null)
  assert.deepEqual([state(stuck).step, state(stuck).needsYou, state(stuck).running], ['building', true, false])
})

test('a dispute is compared once by a fresh job, then the user decides', () => {
  const start = [...until('started', 'T1'), { is: 'tests-drafted', task: 'T1', base: 'c4', commit: 't1', words: wordsFor(['R1.1']) }, { is: 'tests-confirmed', task: 'T1', ms: 1 }] satisfies Happening[]
  const disputed = [...start, ...refusal('T1', 'w1', 'The test wants red.')]
  assert.deepEqual(next(disputed), job('dispute', 'T1'))
  const verdict = (say: 'test-is-right' | 'test-is-wrong' | 'unclear'): Happening => ({ is: 'verdict', task: 'T1', verdict: { verdict: say, reason: 'The brief says so.' } })
  assert.deepEqual(next([...disputed, verdict('test-is-right')]), job('build', 'T1', 2))
  assert.deepEqual(next([...disputed, verdict('test-is-wrong')]), job('tests', 'T1'))
  const second = next([...disputed, verdict('test-is-right'), ...refusal('T1', 'w2', 'Still wrong.')])
  assert.ok(second?.do === 'note' && second.event.is === 'stuck' && second.event.about === 'dispute' && /Still wrong/.test(second.event.question))
  const asked = [...disputed, verdict('test-is-right'), ...refusal('T1', 'w2', 'Still wrong.'), second.event]
  assert.deepEqual(next([...asked, { is: 'helped', task: 'T1', answer: 'The test is right' }]), job('build', 'T1', 1))
  assert.deepEqual(next([...asked, { is: 'helped', task: 'T1', answer: 'Blue, please' }]), job('tests', 'T1'))
})

test('writing jobs get three tries, then the app waits, and continuing starts afresh', () => {
  const start = until('started').slice(0, 1)
  const failed = [...start, ...failure('questions', null), ...failure('questions', null)]
  assert.deepEqual(next(failed), job('questions', null, 3))
  const hold = held(next([...failed, ...failure('questions', null)]))
  assert.match(hold.detail, /red \(3 times\).*it broke/)
  assert.deepEqual(next([...failed, ...failure('questions', null), hold, { is: 'continued' }]), job('questions'))
})

test('limits hold before the next job, never before the checks of finished work, and allow the same again', () => {
  const limited: Happening = { is: 'settings', settings: settings({ limits: { costUsd: 2, minutes: null, attempts: 3 } }) }
  const priced = (happenings: Happening[]) => happenings.map((each): Happening => (each.is === 'tried' ? { ...each, costUsd: 0 } : each)) // Or the limit couldn't work.
  const working = [...priced(until('started', 'T1')), limited, started('tests', 'T1'), tried('tests', 'T1', { costUsd: 2.5 }), { is: 'tests-drafted', task: 'T1', base: 'c4', commit: 't1', words: wordsFor(['R1.1']) }] satisfies Happening[]
  assert.deepEqual(next(working), { do: 'confirm-tests', task: 'T1' })
  const confirmed: Happening[] = [...working, { is: 'tests-confirmed', task: 'T1', ms: 1 }]
  const hold = held(next(confirmed))
  assert.equal(hold.for, 'limit')
  assert.match(hold.detail, /\$2\.00/)
  const on: Happening[] = [...confirmed, hold, { is: 'continued' }]
  assert.deepEqual(next(on), job('build', 'T1'))
  assert.equal(held(next([...on, started('build', 'T1'), tried('build', 'T1', { outcome: 'failed', costUsd: 2 })])).for, 'limit')
  assert.equal(state(on).costUsd, 2.5)

  const short: Happening = { is: 'settings', settings: settings({ limits: { costUsd: null, minutes: 1, attempts: 3 } }) }
  assert.equal(held(next([...until('started', 'T1'), short, ...failure('tests', 'T1', { ms: 61_000 })])).for, 'limit')
})

test('pausing and continuing does not lift a limit', () => {
  const limited: Happening = { is: 'settings', settings: settings({ limits: { costUsd: 2, minutes: null, attempts: 3 } }) }
  const before = until('started', 'T1').map((each): Happening => (each.is === 'tried' ? { ...each, costUsd: 0 } : each))
  assert.equal(held(next([...before, limited, ...failure('tests', 'T1', { costUsd: 2 }), { is: 'paused' }, { is: 'continued' }])).for, 'limit')
})

test('"local only" takes cloud models out at every step', () => {
  const mixed = settings({ localOnly: true })
  for (const stage of Object.values(mixed.models)) stage.push(home)
  for (const [kind, id, before] of [['questions', null, story.slice(0, 1)], ['look', null, until('look-proposed').slice(0, -2)], ['plan', null, until('planned').slice(0, -2)], ['tests', 'T1', until('started', 'T1')]] as const) {
    assert.deepEqual(next([...before, { is: 'settings', settings: mixed }]), job(kind, id, 1, home))
  }
  const only = [...until('started', 'T1'), { is: 'settings', settings: settings({ localOnly: true }) }] satisfies Happening[]
  assert.match(held(next(only)).detail, /local only/)
  assert.deepEqual(state(only).sentTo, ['red inc.'], 'it has received the brief already')
  assert.deepEqual(state([story[0]!, { is: 'settings', settings: mixed }]).sentTo, [])
  assert.deepEqual(state([story[0]!]).sentTo, ['red inc.'])
})

test('the look is asked about again only when a change adds a shared component', () => {
  const after = brief([requirement(1), requirement(2), requirement(3)])
  const change = (components: string[]): Happening[] => [
    ...story, { is: 'change-asked', text: 'sort them' }, { is: 'questions-done' }, { is: 'brief-written', brief: after }, { is: 'brief-approved', brief: after },
    { is: 'brief-saved', commit: 'd1' }, { is: 'moved', commit: 'd1' },
    { is: 'planned', architecture: { modules: [] }, plan: plan([task(1), task(2), task(3, { components })]), added: ['T3'], commit: 'd2' }, { is: 'moved', commit: 'd2' },
  ]
  assert.deepEqual(next([...story, { is: 'change-asked', text: 'sort them' }]), job('questions'))
  assert.deepEqual(next(change([]).slice(0, -2)), job('plan'))
  assert.deepEqual(next(change([])), job('tests', 'T3'))
  assert.deepEqual(next(change(['Slider'])), job('look'))
  assert.equal(state(change(['Slider'])).step, 'look')
})

test("a lesson never keeps finished work waiting", () => {
  const fixed = { failed: 'w1', passed: 'w2', problems: ['x'], check: 'code', model: red }
  const learned = [...until('task-done', 'T1'), { is: 'task-done', task: 'T1', evidence: evidence('T1', ['R1.1']), commit: 'c5', fixed, ms: 1 }, { is: 'moved', commit: 'c5' }] satisfies Happening[]
  assert.deepEqual(next(learned), job('lesson', 'T1'))
  const ends = (happenings: Happening[]) => {
    const step = next(happenings)
    assert.ok(step?.do === 'note' && step.event.is === 'lesson-ended' && step.event.saved === null, JSON.stringify(step))
  }
  const refused = [started('lesson', 'T1'), tried('lesson', 'T1', { outcome: 'failed', problems: ['too long'] })]
  assert.deepEqual(next([...learned, ...refused]), job('lesson', 'T1', 2))
  ends([...learned, ...refused, ...refused])
  ends([...learned, { is: 'settings', settings: settings({ localOnly: true }) }])
  ends([...learned, { is: 'settings', settings: settings({ limits: { costUsd: null, minutes: 0.001, attempts: 1 } }) }])
  ends([...learned, started('lesson', 'T1'), tried('lesson', 'T1', { outcome: 'no-sign-in', problems: ['x'] })])
})

test('the state shows what runs, survives JSON and never holds a function', () => {
  const during = [...until('task-done', 'T1')]
  const checking = state(during, { step: { do: 'check-work', task: 'T1' }, checks: passed(['scope']), since: 0 })
  assert.deepEqual([checking.doing, checking.tasks[0]!.status, checking.tasks[0]!.checks.length, checking.running], ['Checking “Build part 1”', 'checking', 1, true])
  assert.deepEqual(JSON.parse(JSON.stringify(checking)), checking)
  assert.equal(state(until('answered')).waiting?.for, 'answer')
  assert.equal(state(until('brief-approved')).waiting?.for, 'brief')
  assert.equal(state(until('look-approved'), { lookPages: ['http://x/1'] }).look?.pages[0], 'http://x/1')
  assert.equal(state(story, { lookPages: ['http://x/1'] }).look?.pages.length, 0)
  assert.equal(state(story).name, 'Twosome')
  assert.equal(state(story).minutes, 0)
})

test('what a user reads about a file leaves out the quoted lines', () => {
  const problems = ["brief.yaml: It isn't valid at line 3:\n\nsummary: One page\n         ^\n"]
  const tries = [1, 2, 3].flatMap(() => failure('questions', null, { problems }))
  const { detail } = held(next([story[0]!, ...tries]))
  assert.match(detail, /that Studio can use\. brief\.yaml: It isn't valid at line 3\.\nContinue to try again/)
})
