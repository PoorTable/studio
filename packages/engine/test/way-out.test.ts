// What the user can do about a part that is stuck, from the journal alone.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Action, AppState, Brief } from '@studio/project'
import { eventFor } from '../src/actions.ts'
import type { Happening } from '../src/events.ts'
import { nextStep, type Step } from '../src/next.ts'
import { recordOf } from '../src/record.ts'
import { stateOf } from '../src/view.ts'
import { architecture, brief, plan, requirement, settings, task, wordsFor } from './samples.ts'
import { at, evidence, home, isCloud, red, started, story, tried, until } from './story.ts'

const recorded = (happenings: Happening[]) => recordOf(happenings.map(at))
const next = (happenings: Happening[]): Step | null => nextStep(recorded(happenings), isCloud)
const state = (happenings: Happening[], changed = false): AppState =>
  stateOf(happenings.map(at), { folder: '/app', step: null, since: null, checks: [], preview: null, lookPages: [], broken: null, changed }, { isCloud, companyOf: (model) => model, now: 0 })
const does = (happenings: Happening[], action: Action): Happening[] => [...happenings, eventFor(recorded(happenings), action)]
const refuses = (happenings: Happening[], action: Action, why: RegExp) => assert.throws(() => eventFor(recorded(happenings), action), (error: Error) => error.name === 'ActionError' && why.test(error.message))
const help = (happenings: Happening[]) => {
  const { waiting } = state(happenings)
  return waiting?.for === 'help' ? waiting : assert.fail(`waits for ${waiting?.for}`)
}
const stuck = (id: string, about: 'tests' | 'build' | 'dispute' = 'build'): Happening => ({ is: 'stuck', task: id, about, question: '?', choices: ['Try again'] })
/** The story with another plan, up to the first part. */
const planned = (now: Brief, ...tasks: ReturnType<typeof task>[]): Happening[] => until('started', 'T1').map((each) => {
  if (each.is === 'planned') return { ...each, plan: plan(tasks), architecture: architecture(), added: tasks.map(({ id }) => id) }
  return each.is === 'look-applied' || each.is === 'brief-approved' ? { ...each, brief: now } : each
})
const three = brief([requirement(1), requirement(2), requirement(3)])

test('every stuck part can be left out, whatever it is stuck on, and what needs it is named first', () => {
  const start = planned(three, task(1), task(2, { dependsOn: ['T1'] }), task(3))
  for (const about of ['tests', 'build', 'dispute'] as const) {
    assert.deepEqual(help([...start, stuck('T1', about)]).leaveOut, { criteria: ['Part 1 works', 'Part 2 works'], parts: ['Build part 2'] })
  }
  assert.deepEqual(help([...start, stuck('T3')]).leaveOut, { criteria: ['Part 3 works'], parts: [] })
  const chain = planned(three, task(1), task(2, { dependsOn: ['T1'] }), task(3, { dependsOn: ['T2'] }))
  assert.equal(help([...chain, stuck('T1')]).leaveOut, null, 'nothing would be left')
  refuses([...chain, stuck('T1')], { do: 'leave-out', task: 'T1' }, /Nothing would be left/)
})

test('leaving a part out takes its criteria out of the brief and goes on with the rest', () => {
  const start = [...planned(three, task(1), task(2, { dependsOn: ['T1'] }), task(3)), stuck('T1')]
  const left = does(start, { do: 'leave-out', task: 'T1' })
  const record = recorded(left)
  assert.deepEqual(record.brief!.requirements.map(({ id }) => id), ['R3'])
  assert.deepEqual([record.tasks, record.plan!.tasks].map((all) => all.length), [1, 1])
  assert.deepEqual(record.brief!.outOfScope, ['Part 1 works', 'Part 2 works'])
  assert.deepEqual(next(left), { do: 'save-brief' })
  const saved: Happening[] = [...left, { is: 'brief-saved', commit: 'l1' }, { is: 'moved', commit: 'l1' }]
  assert.deepEqual(next(saved), { do: 'job', job: 'tests', task: 'T3', model: red, attempt: 1 })
  assert.equal(state(saved).waiting, null)
  assert.deepEqual(state(left).conversation.slice(-2).map(({ from, text }) => [from, text]), [
    ['user', 'Leave this out'], ['studio', '“Build part 1” and “Build part 2” are out of the brief. Studio goes on with the rest.'],
  ])
})

test('an app is done once everything that is stuck was left out, and says nothing about it', () => {
  const built = [...until('started', 'T2'), stuck('T2')]
  const left: Happening[] = [...does(built, { do: 'leave-out', task: 'T2' }), { is: 'brief-saved', commit: 'l1' }, { is: 'moved', commit: 'l1' }]
  assert.deepEqual(next(left), { do: 'report' })
  assert.equal(state([...left, { is: 'reported', commit: null, problem: null }]).step, 'done')
  assert.notEqual(state(built).step, 'done')
})

test('leaving out a change of something that works keeps what works, in its old words', () => {
  const changed = brief([requirement(1, [{ id: 'R1.1', text: 'Part 1 works offline', test: 'browser' }]), requirement(2), requirement(3)])
  changed.requirements[0]!.text = 'I want part 1 on a train'
  const start: Happening[] = [
    ...story, { is: 'change-asked', text: 'offline' }, { is: 'questions-done' }, { is: 'brief-written', brief: changed }, { is: 'brief-approved', brief: changed },
    { is: 'brief-saved', commit: 'd1' }, { is: 'moved', commit: 'd1' },
    { is: 'planned', architecture: architecture(), plan: plan([task(1), task(2), task(3, { criteria: ['R1.1'] }), task(4, { criteria: ['R3.1'] })]), added: ['T3', 'T4'], commit: 'd2' }, { is: 'moved', commit: 'd2' },
    stuck('T3'),
  ]
  assert.deepEqual(help(start).leaveOut, { criteria: ['Part 1 works offline'], parts: [] })
  const record = recorded(does(start, { do: 'leave-out', task: 'T3' }))
  assert.deepEqual(record.brief!.requirements.map(({ text, criteria }) => [text, criteria[0]!.text]), [['I want part 1', 'Part 1 works'], ['I want part 2', 'Part 2 works'], ['I want part 3', 'Part 3 works']])
  // With the other one left out too, the app is what it was before the change.
  const all = [...does(start, { do: 'leave-out', task: 'T3' }), stuck('T4')]
  const back: Happening[] = [...does(all, { do: 'leave-out', task: 'T4' }), { is: 'brief-saved', commit: 'l2' }, { is: 'moved', commit: 'l2' }, { is: 'reported', commit: null, problem: null }]
  assert.equal(state(back).step, 'done')
})

test('what the left out part should have tested again goes to another one, or is checked by itself', () => {
  const changed = brief([{ ...requirement(1), text: 'I want part 1 on every page' }, requirement(2), requirement(3), requirement(4)])
  const start: Happening[] = [
    ...story, { is: 'change-asked', text: 'more' }, { is: 'questions-done' }, { is: 'brief-written', brief: changed }, { is: 'brief-approved', brief: changed },
    { is: 'brief-saved', commit: 'd1' }, { is: 'moved', commit: 'd1' },
    { is: 'planned', architecture: architecture(), plan: plan([task(1), task(2), task(3), task(4)]), added: ['T3', 'T4'], commit: 'd2' }, { is: 'moved', commit: 'd2' }, stuck('T4'),
  ]
  const one = does(start, { do: 'leave-out', task: 'T4' })
  assert.deepEqual(recorded(one).tasks.at(-1)!.retests, ['R1.1'])
  const none: Happening[] = [...does([...one, stuck('T3')], { do: 'leave-out', task: 'T3' }), { is: 'brief-saved', commit: 'l1' }, { is: 'moved', commit: 'l1' }]
  assert.deepEqual(next(none), { do: 'check-changes' })
  const again = evidence('T2', ['R2.1', 'R1.1'], { finishedAt: '2026-12-29T11:00:00.000Z', words: { ...wordsFor(['R1.1', 'R2.1']), R1: 'I want part 1 on every page' } })
  assert.deepEqual(next([...none, { is: 'adopted-checked', evidence: again, commit: 'l2', ms: 1 }, { is: 'moved', commit: 'l2' }]), { do: 'report' })
})

test('only a stuck part can be left out, and only by its own name', () => {
  const start = planned(three, task(1), task(2), task(3))
  refuses(start, { do: 'leave-out', task: 'T1' }, /isn't stuck/)
  refuses([...start, stuck('T1')], { do: 'leave-out', task: 'T2' }, /isn't stuck/)
  refuses([...start, stuck('T1')], { do: 'leave-out', task: 'T9' }, /isn't stuck/)
})

const refusedTests = (passing?: string[], words = ['R1.1'], id = 'T1'): Happening[] => [
  started('tests', id), tried('tests', id), { is: 'tests-drafted', task: id, base: 'c4', commit: 't1', words: wordsFor(words) },
  { is: 'tests-refused', task: id, problems: ['R1.1 passes already'], ms: 1, ...(passing && { passing }) },
]
const thrice = (...last: Happening[]) => [...until('started', 'T1'), ...refusedTests(['R1.1']), ...refusedTests(['R1.1']), ...last]
const ask = (happenings: Happening[]): Happening[] => {
  const step = next(happenings)
  return step?.do === 'note' && step.event.is === 'stuck' ? [...happenings, step.event] : assert.fail(`${JSON.stringify(step)} doesn't ask`)
}

test('"It works already" is offered when nothing else was wrong with the last tests, and never otherwise', () => {
  assert.deepEqual(next([...until('started', 'T1'), ...refusedTests(['R1.1'])]), { do: 'job', job: 'tests', task: 'T1', model: red, attempt: 2 }, 'the tries come first')
  const asked = ask(thrice(...refusedTests(['R1.1'])))
  assert.deepEqual(help(asked).worksAlready, ['Part 1 works'])
  assert.match(help(asked).question, /“Build part 1”.*pass already.*red \(3 times\)/)

  const never: Happening[][] = [
    ask(thrice(...refusedTests())), // Something else was wrong, or an older journal that doesn't say.
    ask(thrice(started('tests', 'T1'), tried('tests', 'T1', { outcome: 'failed', problems: ['It passes already. It works already.'] }))),
    [...until('started', 'T1'), ...refusedTests(['R1.1']), stuck('T1', 'build')],
    [...until('started', 'T1'), { is: 'stuck', task: 'T1', about: 'tests', question: 'It works already', choices: ['It works already', 'Leave this out'] }],
  ]
  for (const each of never) {
    assert.deepEqual(help(each).worksAlready, [])
    refuses(each, { do: 'works-already', task: 'T1' }, /isn't open/)
  }
  refuses(thrice(...refusedTests(['R1.1'])), { do: 'works-already', task: 'T1' }, /isn't open/)
  refuses(asked, { do: 'works-already', task: 'T2' }, /isn't open/)
})

test('words that only sound like a decision decide nothing', () => {
  const asked = ask(thrice(...refusedTests(['R1.1'])))
  for (const answer of ['It works already', 'works-already', 'Leave this out', 'leave-out']) {
    const after = recorded(does(asked, { do: 'help', answer }))
    assert.equal(after.brief!.requirements.length, 2)
    assert.deepEqual(after.tasks[0]!.neverFailed, [])
    assert.deepEqual(next(does(asked, { do: 'help', answer })), { do: 'job', job: 'tests', task: 'T1', model: red, attempt: 1 })
  }
})

test('after "It works already" every check runs on the tests, and the result says that they were never seen failing', () => {
  const said = does(ask(thrice(...refusedTests(['R1.1']))), { do: 'works-already', task: 'T1' })
  assert.deepEqual(said.at(-1), { is: 'works-already', task: 'T1', criteria: ['R1.1'] })
  assert.deepEqual(next(said), { do: 'check-work', task: 'T1' })
  const { work, neverFailed } = recorded(said).tasks[0]!
  assert.deepEqual([work, neverFailed], [{ base: 'c4', commit: 't1', dispute: null }, ['R1.1']])
  // What the checks refuse has to be built like everything else.
  const refused: Happening[] = [...said, { is: 'work-refused', task: 'T1', checks: [{ check: 'acceptance', outcome: 'failed', failures: ['x'], ms: 1 }], problems: ['acceptance: x'], ms: 1 }]
  assert.deepEqual(next(refused), { do: 'job', job: 'build', task: 'T1', model: red, attempt: 1 })
  // New tests are new, so nobody has said anything about them.
  assert.deepEqual(recorded([...refused, { is: 'dropped', task: 'T1', what: 'tests' }]).tasks[0]!.neverFailed, [])
})

test('a part of which only some works already is built, without the user having to say it twice', () => {
  const both = brief([requirement(1, [{ id: 'R1.1', text: 'Part 1 works', test: 'browser' }, { id: 'R1.2', text: 'Part 1 works', test: 'browser' }]), requirement(2)])
  const start = planned(both, task(1, { criteria: ['R1.1', 'R1.2'] }), task(2))
  const refused = refusedTests(['R1.1'], ['R1.1', 'R1.2'])
  const said = does(ask([...start, ...refused, ...refused, ...refused]), { do: 'works-already', task: 'T1' })
  assert.deepEqual(next(said), { do: 'job', job: 'build', task: 'T1', model: red, attempt: 1 })
  assert.deepEqual(recorded(said).tasks[0]!.neverFailed, ['R1.1'])
})

test('an app with such a part can be done, and never says that all of it was shown', () => {
  const waved = story.map((each): Happening => (each.is === 'task-done' && each.task === 'T2' ? { ...each, evidence: evidence('T2', ['R2.1'], { neverFailed: ['R2.1'] }) } : each))
  const { step, conversation } = state(waved)
  assert.equal(step, 'done')
  assert.match(conversation.at(-1)!.text, /These were never seen failing, because you said that they work already:\n- Part 2 works/)
  assert.ok(conversation.some(({ text }) => text === '“Build part 2” passes every check. You said that some of it works already, so nobody has seen those tests fail.'))
  assert.doesNotMatch(state(story).conversation.at(-1)!.text, /never seen/)
})

test('while a part is stuck the brief can be changed, and everything that is not built yet is planned again', () => {
  const start = [...until('started', 'T2'), stuck('T2')]
  refuses(until('started', 'T2'), { do: 'change', text: 'x' }, /once this app is finished/)
  const asked = does(start, { do: 'change', text: 'Without part 2, but with 3' })
  assert.deepEqual(next(asked), { do: 'job', job: 'questions', task: null, model: red, attempt: 1 })
  const record = recorded(asked)
  assert.deepEqual([record.tasks.map(({ task }) => task.id), record.plan!.tasks.map(({ id }) => id), record.before!.requirements.map(({ id }) => id)], [['T1'], ['T1'], ['R1']])
  assert.deepEqual([state(asked).waiting, state(asked).step], [null, 'questions'])
  const now = brief([requirement(1), requirement(2), requirement(3)])
  const approved: Happening[] = [...asked, { is: 'questions-done' }, { is: 'brief-written', brief: now }, { is: 'brief-approved', brief: now }, { is: 'brief-saved', commit: 'd1' }, { is: 'moved', commit: 'd1' }]
  assert.deepEqual(next(approved), { do: 'job', job: 'plan', task: null, model: red, attempt: 1 })
})

test('a brief that only drops what was stuck is a change too, and nothing has to be planned for it', () => {
  const asked = does([...until('started', 'T2'), stuck('T2')], { do: 'change', text: 'Without part 2' })
  const now = brief([requirement(1)])
  const written: Happening[] = [...asked, { is: 'questions-done' }, { is: 'brief-written', brief: now }]
  const approved: Happening[] = [...does(written, { do: 'approve-brief', brief: now }), { is: 'brief-saved', commit: 'd1' }, { is: 'moved', commit: 'd1' }]
  assert.deepEqual(next(approved), { do: 'report' })
  const finished: Happening[] = [...story, { is: 'change-asked', text: 'x' }, { is: 'questions-done' }, { is: 'brief-written', brief: brief() }]
  refuses(finished, { do: 'approve-brief', brief: brief() }, /Nothing in this brief differs/)
})

test('a brief that changes before anything is built starts over with the plan', () => {
  const asked = does([...until('started', 'T1'), stuck('T1')], { do: 'change', text: 'Simpler' })
  const { tasks, plan: old, architecture: modules, before } = recorded(asked)
  assert.deepEqual([tasks, old, modules, before!.requirements], [[], null, null, []])
})

test('a job that was still running for a part that is gone changes nothing but the cost', () => {
  const asked = does([...until('started', 'T1'), stuck('T1'), started('build', 'T2')], { do: 'change', text: 'Simpler' })
  const after = recorded([...asked, tried('build', 'T2', { outcome: 'uncounted', costUsd: 2 }), { is: 'task-done', task: 'T2', evidence: evidence('T2', ['R2.1']), commit: 'zz', fixed: null, ms: 1 }])
  assert.deepEqual([after.costUsd, after.commit, after.job, after.tasks], [2, 'c4', null, []])
  assert.throws(() => recorded([...until('started', 'T1'), stuck('T9')]), /T9, which isn't in the plan/)
})

test('a requirement that lost its tests is planned again, and the user is asked at once whether it still works', () => {
  const two = { ...requirement(1), criteria: [...requirement(1).criteria, { id: 'R1.2', text: 'More of part 1', test: 'browser' as const }] }
  const now = brief([requirement(1), requirement(2), requirement(3)])
  const start: Happening[] = [
    ...story.map((each): Happening => (each.is === 'look-applied' ? { ...each, brief: brief([two, requirement(2)]) } : each.is === 'task-done' && each.task === 'T1' ? { ...each, evidence: evidence('T1', ['R1.1', 'R1.2'], { words: { ...wordsFor(['R1.1']), 'R1.2': 'More of part 1' } }) } : each)),
    { is: 'change-asked', text: 'x' }, { is: 'questions-done' }, { is: 'brief-written', brief: now }, { is: 'brief-approved', brief: now }, { is: 'brief-saved', commit: 'd1', untested: ['R1.1'] }, { is: 'moved', commit: 'd1' },
  ]
  const { before } = recorded(start)
  assert.deepEqual(before!.requirements.flatMap(({ criteria }) => criteria).map(({ id }) => id), ['R1.2', 'R2.1'])
  const again: Happening[] = [...start, { is: 'planned', architecture: architecture(), plan: plan([task(1), task(2), task(3, { criteria: ['R1.1'] }), task(4, { criteria: ['R3.1'] })]), added: ['T3', 'T4'], commit: 'd2' }, { is: 'moved', commit: 'd2' }, ...refusedTests(['R1.1'], ['R1.1'], 'T3')]
  assert.match(help(ask(again)).question, /“Build part 3”.*pass already/)
})

test('a cost limit that can not work pauses once, and the user can go on without it', () => {
  const limited = (limits: Partial<ReturnType<typeof settings>['limits']>, model = red): Happening[] => [
    { ...story[0]!, settings: { ...settings({ limits: { costUsd: 5, minutes: null, attempts: 3, ...limits } }), models: settings().models } } as Happening,
    started('questions', null, model), tried('questions', null, { model }), { is: 'questions-done' },
  ]
  const start = limited({})
  const step = next(start)
  assert.ok(step?.do === 'note' && step.event.is === 'held' && step.event.for === 'no-cost', JSON.stringify(step))
  assert.match(step.event.detail, /limit of \$5\.00.*red doesn't say what its work costs.*Continue/)
  assert.equal(state([...start, step.event]).waiting?.for, 'no-cost')
  const on: Happening[] = [...start, step.event, { is: 'continued' }]
  assert.deepEqual(next(on), { do: 'job', job: 'brief', task: null, model: red, attempt: 1 })
  assert.deepEqual(next([...on, started('brief'), tried('brief', null, { outcome: 'failed', problems: ['x'] })]), { do: 'job', job: 'brief', task: null, model: red, attempt: 2 }, 'only once')

  const goesOn = (happenings: Happening[]) => assert.equal(next(happenings)?.do, 'job')
  goesOn(limited({ costUsd: null }))
  goesOn(limited({}, home)) // A local model costs nothing.
  goesOn([start[0]!, started('questions'), tried('questions', null, { costUsd: 0 }), { is: 'questions-done' }])
  goesOn([start[0]!, started('questions'), tried('questions', null, { outcome: 'uncounted' })])
  // The limit still counts what other models say.
  const over = next([...on, started('brief'), tried('brief', null, { costUsd: 6, outcome: 'failed', problems: ['x'] })])
  assert.ok(over?.do === 'note' && over.event.is === 'held' && over.event.for === 'limit')
})

test('a finished app that was changed says so, and one word checks it again', () => {
  assert.deepEqual([state(story).changed, state(story, true).changed], [false, true])
  assert.equal(state(until('reported'), true).changed, false, 'only a finished app claims anything')
  const asked = does(story, { do: 'check' })
  assert.equal(asked.at(-1)!.is, 'check-asked')
  assert.deepEqual(next(asked), { do: 'report' }, 'and whatever changed is adopted and checked before that')
  assert.notEqual(state(asked).step, 'done')
  refuses(until('reported'), { do: 'check' }, /finished/)
})

test('a part that only a person can judge is built, and nobody says that it works', () => {
  const byHand = brief([requirement(1), requirement(2, [{ id: 'R2.1', text: 'Part 2 works', test: 'by-hand' }])])
  const texts = (happenings: Happening[]) => state(happenings).conversation.map(({ text }) => text)
  const now = story.map((each): Happening => (each.is === 'look-applied' ? { ...each, brief: byHand } : each))
  assert.ok(texts(now).includes('“Build part 2” is built. No test can judge it, so please look at it yourself.'))
  assert.ok(texts(now).includes('“Build part 1” works. It passed every check.'))
  assert.match(texts(now).at(-1)!, /^Every part is built\. What a test can check passed\./)
  assert.match(texts(story).at(-1)!, /^Every part is built and passed its checks\.$/)
})
