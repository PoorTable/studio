import { MOST_TRIES, type Brief, type CriterionResult, type Settings, type TaskEvidence, type TaskState } from '@studio/project'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeChoices, choiceOf, onlyModel, theModel, TRIES, whereItGoes } from '../browser/choices.ts'
import { idsOf, nextCriterion, nextRequirement } from '../browser/ids.ts'
import { mix, tintOf } from '../browser/colors.ts'
import { notTested, overall, requirementResult } from '../browser/results.ts'
import { appLink, modelsLink, readRoute } from '../browser/route.ts'
import { changedColors, companies, dollars, duration, list, need, standing, toCheck } from '../browser/words.ts'
import { HABIT_BRIEF, later, MODELS, passed, SETTINGS } from '../demo/content.ts'
import { SettingsBody } from '../src/requests.ts'
import { cardOf } from '../src/view.ts'
import { appState, settings as claudeOnly } from './fixture.ts'

const criterion = (id: string, test: Brief['requirements'][number]['criteria'][number]['test'] = 'browser') => ({ id, text: `Text of ${id}`, test })
const requirement = (id: string, ...criteria: ReturnType<typeof criterion>[]) => ({ id, title: `Title of ${id}`, text: id, criteria })
const brief: Brief = {
  ...HABIT_BRIEF,
  requirements: [requirement('R1', criterion('R1.1'), criterion('R1.2')), requirement('R2', criterion('R2.1'), criterion('R2.2', 'by-hand'))],
}

const shots = [390, 1280].map((width) => ({ file: `${width}.png`, width, label: 'Start' }))
function part(id: string, hour: number, outcomes: Record<string, CriterionResult['outcome']>, changes: Partial<TaskEvidence> = {}): TaskState {
  const criteria = Object.entries(outcomes).map(([id, outcome]) => ({ id, outcome, tests: [`Test of ${id}`], screenshots: shots, recording: null }))
  return {
    ...later(id, id), status: 'done',
    evidence: {
      task: id, title: id, module: 'main', criteria, checks: passed(), builtBy: { model: 'claude', agentModel: null, attempts: 1 }, costUsd: null, hints: [],
      finishedAt: `2026-12-29T${hour}:00:00Z`, words: { R1: 'R1', R2: 'R2', ...Object.fromEntries(criteria.map(({ id }) => [id, `Text of ${id}`])) }, ...changes,
    },
  }
}
const [first, second] = brief.requirements as [Brief['requirements'][number], Brief['requirements'][number]]
const both = { 'R1.1': 'passed', 'R1.2': 'passed' } as const

test('requirements are judged by the shared rule, with its reasons', () => {
  assert.equal(requirementResult(first, []).outcome, 'not-tested')
  assert.equal(requirementResult(first, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'not-tested' })]).outcome, 'not-tested')
  assert.equal(requirementResult(first, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'failed' })]).outcome, 'failed')
  const shown = requirementResult(first, [part('T1', 10, both)])
  assert.deepEqual([shown.outcome, shown.why, shown.shown.length], ['passed', [], 2])
  const unchecked = requirementResult(first, [part('T1', 10, both, { checks: [] })])
  assert.deepEqual([unchecked.outcome, unchecked.criteria[0]!.why], ['not-tested', "The scope check didn't run."])
})

test('what is about the whole requirement is told apart from what is about one criterion', () => {
  const reworded = requirementResult({ ...first, text: 'Something else' }, [part('T1', 10, both)])
  assert.deepEqual([reworded.outcome, reworded.why], ['not-tested', ['Its description has changed since it was tested.']])
  const mixed = requirementResult({ ...first, text: 'Something else' }, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'not-tested' })])
  assert.deepEqual([mixed.why, mixed.criteria[1]!.why], [['Its description has changed since it was tested.'], "The tests didn't check it."])
})

test('a criterion with other words than its test had shows nothing of the old proof', () => {
  const result = requirementResult({ ...first, criteria: [{ ...first.criteria[0]!, text: 'Something new' }, first.criteria[1]!] }, [part('T1', 10, both)])
  assert.deepEqual(result.criteria.map(({ outcome, why, tests }) => [outcome, why, tests]), [['not-tested', 'It has changed since it was tested.', []], ['passed', null, ['Test of R1.2']]])
  // Something else under an id that was used before.
  const reused = requirementResult({ ...first, criteria: first.criteria.map((each) => ({ ...each, text: 'Never built' })) }, [part('T1', 10, both)])
  assert.deepEqual([reused.outcome, reused.evidence, reused.shown], ['not-tested', [], []])
})

test('what no test has shown is named with the reason, and what only a person can judge is named apart from it', () => {
  const tasks = [part('T1', 10, { ...both, 'R2.1': 'passed', 'R2.2': 'passed' })]
  assert.deepEqual(overall(brief, tasks), { all: 2, passed: 1, byHand: 1, open: 0, neverFailed: [], check: ['Text of R2.2'] })
  assert.deepEqual([requirementResult(second, tasks).outcome, notTested(brief, tasks)], ['by-hand', []])

  const open = [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'not-tested', 'R2.1': 'passed' })]
  assert.deepEqual(notTested(brief, open), [{ text: 'Text of R1.2', why: "The tests didn't check it." }])
  assert.deepEqual(overall(brief, open), { all: 2, passed: 0, byHand: 1, open: 1, neverFailed: [], check: ['Text of R2.2'] })

  const narrow = part('T1', 10, both)
  for (const each of narrow.evidence!.criteria) each.screenshots = shots.slice(0, 1)
  assert.deepEqual(notTested({ ...brief, requirements: [first] }, [narrow]), [{ text: 'Title of R1', why: 'There is no screenshot at 1280 px.' }])
})

test('an app is only called finished when it is, and only fully tested when that was shown', () => {
  const card = {
    id: 'a', name: 'A', step: 'done', running: false, needsYou: false, changed: false, look: null, waitingFor: null,
    parts: { done: 4, all: 4, stuck: 0 }, proven: { all: 4, passed: 4, byHand: 0, open: 0, neverFailed: [] as string[], check: [] as string[] },
  } as const
  assert.equal(standing(card), 'Finished, every test passed')
  assert.equal(standing({ ...card, proven: { all: 4, passed: 3, byHand: 1, open: 0, neverFailed: [], check: ['The tone'] } }), 'Finished, tested as far as possible')
  assert.equal(standing({ ...card, proven: { all: 4, passed: 2, byHand: 1, open: 1, neverFailed: [], check: ['The tone'] } }), 'Finished, 2 of 4 requirements shown to work')
  assert.equal(standing({ ...card, proven: null }), 'Finished')
  assert.equal(standing({ ...card, parts: { done: 3, all: 4, stuck: 1 } }), 'Not finished, 1 part is stuck')
  assert.equal(standing({ ...card, parts: { done: 1, all: 4, stuck: 2 } }), 'Not finished, 2 parts are stuck')
  assert.equal(standing({ ...card, parts: { done: 3, all: 4, stuck: 0 } }), 'Not finished, 3 of 4 parts done')
  assert.equal(need({ ...card, waitingFor: 'sign-in' }), 'Needs you to sign in')
  assert.equal(need({ ...card, waitingFor: 'no-cost' }), "Your cost limit can't work")
})

test('a finished app names on Home what is left to check by hand', () => {
  const card = { step: 'done', changed: false, proven: { all: 4, passed: 3, byHand: 1, open: 0, neverFailed: [] as string[], check: ['The tone', 'The sun'] as string[] } } as const
  assert.equal(toCheck(card), 'Check by hand: The tone; The sun')
  assert.equal(toCheck({ ...card, proven: { ...card.proven, check: ['a', 'b', 'c', 'd'] } }), 'Check by hand: a; b; and 2 more')
  assert.equal(toCheck({ ...card, step: 'building' }), null)
  assert.equal(toCheck({ ...card, proven: { ...card.proven, check: [] } }), null)
})

test('the overview counts by the same rule', () => {
  const app = appState({ step: 'done', brief, tasks: [part('T1', 10, { ...both, 'R2.1': 'passed' }), { ...later('T2', 'More'), status: 'stuck' }] })
  assert.deepEqual([cardOf(app, app).proven, cardOf(app, app).parts], [{ all: 2, passed: 1, byHand: 1, open: 0, neverFailed: [], check: ['Text of R2.2'] }, { done: 1, all: 2, stuck: 1 }])
  assert.equal(standing(cardOf(app, app)), 'Not finished, 1 part is stuck')
})

test('new requirements and criteria get an id that nothing had before', () => {
  const used = [...idsOf({ brief, tasks: [part('T1', 10, { 'R7.4': 'passed' })] }), 'R9.1']
  assert.equal(nextRequirement(used), 'R10')
  assert.equal(nextCriterion('R1', used), 'R1.3')
  assert.equal(nextCriterion('R7', used), 'R7.5')
  assert.equal(nextRequirement([]), 'R1')
  assert.equal(nextCriterion('R1', ['R11.8', 'R1']), 'R1.1')
})

test('names the companies that receive an app, and none for "Local only"', () => {
  assert.deepEqual(companies(SETTINGS, MODELS).toSorted(), ['Anthropic', 'DeepSeek'])
  assert.deepEqual(companies(claudeOnly, MODELS), ['Anthropic'])
  assert.deepEqual(companies({ ...SETTINGS, localOnly: true }, MODELS), [])
})

test('changes the models without touching other settings', () => {
  assert.equal(theModel(SETTINGS), null)
  assert.equal(theModel(claudeOnly), 'claude')
  const one: Settings = onlyModel(SETTINGS, choiceOf('claude', SETTINGS, MODELS))
  assert.equal(theModel(one), 'claude')
  assert.deepEqual({ ...one, models: SETTINGS.models }, SETTINGS)
  const renamed = changeChoices(claudeOnly, (choice) => ({ ...choice, passEnv: ['MY_KEY'] }))
  assert.ok(Object.values(renamed.models).flat().every(({ passEnv }) => passEnv[0] === 'MY_KEY'))
})

test('reads its own addresses, and goes home from any other', () => {
  assert.deepEqual(readRoute(appLink('a/b?c', 'tests')), { page: 'app', id: 'a/b?c', tab: 'tests' })
  assert.deepEqual(readRoute(appLink('twosome')), { page: 'app', id: 'twosome', tab: null })
  assert.deepEqual(readRoute('#/apps/twosome/nonsense'), { page: 'app', id: 'twosome', tab: null })
  assert.deepEqual(readRoute(modelsLink('twosome')), { page: 'models', id: 'twosome', setup: null })
  assert.deepEqual(readRoute(modelsLink()), { page: 'models', id: null, setup: null })
  assert.deepEqual(readRoute('#/new'), { page: 'home', fresh: true })
  for (const hash of ['', '#', '#/', '#/apps', '#/apps/%', '#/<b>']) assert.deepEqual(readRoute(hash), { page: 'home', fresh: false })
})

test('says lists, money and time in plain words', () => {
  assert.equal(list(['a', 'b', 'c']), 'a, b and c')
  assert.equal(dollars(20), '$20')
  assert.equal(dollars(1.8), '$1.80')
  assert.equal(duration(1), '1 minute')
  assert.equal(duration(130), '2 hours 10 minutes')
})

test('no color of an agent gets into a style as anything but a color', () => {
  assert.match(mix('red;background:url(https://example.com)', '#ffffff', 0.5), /^#[0-9a-f]{6}$/)
  assert.match(tintOf({ background: 'url(https://example.com)', primary: 'x' })!, /^hsl\(\d+ \d+% \d+%\)$/)
  assert.equal(tintOf(null), undefined)
})

test('the start page promises nothing before a model is chosen', () => {
  const nothing: Settings = { ...SETTINGS, localOnly: false, models: { questions: [], design: [], planning: [], tests: [], building: [] } }
  assert.match(whereItGoes(nothing, MODELS), /^Choose a model first/)
  assert.match(whereItGoes({ ...SETTINGS, models: { ...SETTINGS.models, tests: [] } }, MODELS), /^Choose a model first/)
  const only = (id: string) => whereItGoes(onlyModel(nothing, choiceOf(id, nothing, MODELS)), MODELS)
  assert.equal(only('claude'), 'Your idea and code will go to Anthropic.')
  assert.equal(only('local'), 'Your idea and code stay on this computer. Only building gets packages from npm.')
})

test('changed colors are named by what they are for', () => {
  const change = (color: Parameters<typeof changedColors>[0][number]['color'], from = '#777777', to = '#767676') => ({ color, from, to })
  assert.equal(changedColors([change('text-muted')]), "Studio made the quieter text darker, so that it's easy to read.")
  assert.equal(changedColors([change('on-primary', '#8fb0ee', '#ffffff')]), "Studio made the text on the main color lighter, so that it's easy to read.")
  assert.equal(changedColors([change('text'), change('on-accent', '#cccccc', '#ffffff'), change('on-danger')]), "Studio made the text and the text on warnings darker and the text on the accent color lighter, so that it's easy to read.")
})

test('a test that nobody has seen failing is a state of its own, never plain green and never a failure', () => {
  const tasks = [part('T1', 10, { ...both, 'R2.1': 'passed' }, { neverFailed: ['R1.2'] })]
  const result = requirementResult(first, tasks)
  assert.deepEqual([result.outcome, result.why, result.criteria.map(({ outcome }) => outcome)], ['works-already', [], ['passed', 'works-already']])
  assert.match(result.criteria[1]!.why!, /never seen failing/)
  assert.deepEqual([overall(brief, tasks), notTested(brief, tasks)], [{ all: 2, passed: 0, byHand: 1, open: 0, neverFailed: ['Text of R1.2'], check: ['Text of R2.2'] }, []])

  const card = (requirements: Brief['requirements'], neverFailed: string[]) => {
    const app = appState({ step: 'done', running: false, brief: { ...brief, requirements }, tasks: [part('T1', 10, { ...both, 'R2.1': 'passed' }, { neverFailed })] })
    return standing(cardOf(app, app))
  }
  assert.equal(card([first], []), 'Finished, every test passed')
  assert.equal(card([first], ['R1.2']), 'Finished, 1 test never seen failing')
  assert.equal(card([first], ['R1.1', 'R1.2']), 'Finished, 2 tests never seen failing')
  assert.equal(card([first, second], ['R1.2']), 'Finished, 1 test never seen failing')
  assert.equal(card([first, second], ['R2.1']), 'Finished, 1 test never seen failing')
})

test('an app that was changed since it was checked is not called finished', () => {
  const app = appState({ step: 'done', running: false, changed: true, brief, tasks: [part('T1', 10, { ...both, 'R2.1': 'passed' })] })
  const card = cardOf(app, app)
  assert.deepEqual([standing(card), toCheck(card)], ['Changed since it was checked', null])
})

test('the page and the engine allow the same number of tries', () => {
  assert.equal(TRIES, MOST_TRIES)
  const tries = (attempts: number) => SettingsBody.safeParse({ ...SETTINGS, limits: { ...SETTINGS.limits, attempts } }).success
  assert.deepEqual([tries(MOST_TRIES), tries(MOST_TRIES + 1)], [true, false])
})
