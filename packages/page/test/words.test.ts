import type { Brief, CriterionResult, Settings, TaskEvidence, TaskState } from '@studio/project'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeChoices, choiceOf, onlyModel, theModel } from '../browser/choices.ts'
import { idsOf, nextCriterion, nextRequirement } from '../browser/ids.ts'
import { mix, tintOf } from '../browser/colors.ts'
import { notTested, provenRequirements, requirementResult } from '../browser/results.ts'
import { appLink, modelsLink, readRoute } from '../browser/route.ts'
import { companies, dollars, duration, list, need, standing } from '../browser/words.ts'
import { HABIT_BRIEF, later, MODELS, passed, SETTINGS } from '../demo/content.ts'
import { cardOf } from '../src/view.ts'
import { appState, settings as claudeOnly } from './fixture.ts'

const criterion = (id: string, test: Brief['requirements'][number]['criteria'][number]['test'] = 'browser') => ({ id, text: `Text of ${id}`, test })
const requirement = (id: string, ...criteria: ReturnType<typeof criterion>[]) => ({ id, title: `Title of ${id}`, text: id, criteria })
const brief: Brief = {
  ...HABIT_BRIEF,
  requirements: [requirement('R1', criterion('R1.1'), criterion('R1.2')), requirement('R2', criterion('R2.1'), criterion('R2.2', 'by-hand'))],
}

function part(id: string, hour: number, outcomes: Record<string, CriterionResult['outcome']>, changes: Partial<TaskEvidence> = {}): TaskState {
  const criteria = Object.entries(outcomes).map(([id, outcome]) => ({ id, outcome, tests: [`Test of ${id}`], screenshots: [], recording: null }))
  return {
    ...later(id, id), status: 'done',
    evidence: {
      task: id, title: id, module: 'main', criteria, checks: passed(), builtBy: { model: 'claude', agentModel: null, attempts: 1 }, costUsd: null, hints: [],
      finishedAt: `2026-12-29T${hour}:00:00Z`, words: Object.fromEntries(criteria.map(({ id }) => [id, `Text of ${id}`])), ...changes,
    },
  }
}
const [first, second] = brief.requirements as [Brief['requirements'][number], Brief['requirements'][number]]
const both = { 'R1.1': 'passed', 'R1.2': 'passed' } as const

test('a requirement only counts as shown when every criterion is proven', () => {
  assert.equal(requirementResult(first, []).outcome, 'open')
  assert.equal(requirementResult(first, [part('T1', 10, { 'R1.1': 'passed' })]).outcome, 'open')
  assert.equal(requirementResult(first, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'not-tested' })]).outcome, 'open')
  assert.equal(requirementResult(first, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'failed' })]).outcome, 'failed')
  assert.equal(requirementResult(first, [part('T1', 10, both)]).outcome, 'passed')
})

test('a result without named tests or with a failed check proves nothing, and says why', () => {
  const nameless = part('T1', 10, both)
  for (const each of nameless.evidence!.criteria) each.tests = []
  assert.deepEqual(requirementResult(first, [nameless]).criteria.map(({ outcome, why }) => [outcome, why]), [['not-tested', 'No test covers it.'], ['not-tested', 'No test covers it.']])
  const unchecked = part('T1', 10, both, { checks: [] })
  assert.equal(requirementResult(first, [unchecked]).outcome, 'open')
  const broken = part('T1', 10, both, { checks: passed().map((each) => (each.check === 'design' ? { ...each, outcome: 'failed' } : each)) })
  assert.equal(requirementResult(first, [broken]).outcome, 'failed')
  assert.equal(requirementResult(first, [broken]).criteria[0]!.why, 'The design check failed.')
})

test('a criterion with other words than its test had is open again, and keeps no old proof', () => {
  const reworded = { ...first, criteria: [{ ...first.criteria[0]!, text: 'Something new' }, first.criteria[1]!] }
  const result = requirementResult(reworded, [part('T1', 10, both)])
  assert.equal(result.outcome, 'open')
  assert.deepEqual(result.criteria.map(({ outcome, why }) => [outcome, why]), [['not-tested', 'It has changed since it was tested.'], ['passed', null]])
  assert.deepEqual(result.criteria[0]!.tests, [])
  // Something else under an id that was used before shows nothing of the old one.
  const reused = requirementResult({ ...first, criteria: first.criteria.map((each) => ({ ...each, text: 'Never built' })) }, [part('T1', 10, both)])
  assert.deepEqual([reused.outcome, reused.evidence, reused.shown], ['open', [], []])
})

test('the newest result counts, whatever the order of the parts', () => {
  const tasks = [part('T2', 12, { 'R1.1': 'failed', 'R1.2': 'passed' }), part('T1', 10, both)]
  assert.equal(requirementResult(first, tasks).outcome, 'failed')
  assert.equal(provenRequirements(brief, tasks), 0)
})

test('what no test has shown stays on the list with the reason, also what only a person can judge', () => {
  const tasks = [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'not-tested', 'R2.1': 'passed', 'R2.2': 'passed' })]
  assert.deepEqual(notTested(brief, tasks), [{ text: 'Text of R1.2', why: 'The tests didn\'t check it.' }, { text: 'Text of R2.2', why: 'Only a person can judge it.' }])
  assert.equal(provenRequirements(brief, tasks), 1)
  assert.equal(requirementResult(second, tasks).outcome, 'passed')
})

test('an app is only called finished when it is, and only fully tested when that was shown', () => {
  const card = { id: 'a', name: 'A', step: 'done', running: false, needsYou: false, look: null, waitingFor: null, parts: { done: 4, all: 4, stuck: 0 }, proven: { done: 4, all: 4 } } as const
  assert.equal(standing(card), 'Finished, every test passed')
  assert.equal(standing({ ...card, proven: { done: 3, all: 4 } }), 'Finished, 3 of 4 requirements shown to work')
  assert.equal(standing({ ...card, proven: null }), 'Finished')
  assert.equal(standing({ ...card, parts: { done: 3, all: 4, stuck: 1 } }), 'Not finished, 1 part is stuck')
  assert.equal(standing({ ...card, parts: { done: 1, all: 4, stuck: 2 } }), 'Not finished, 2 parts are stuck')
  assert.equal(standing({ ...card, parts: { done: 3, all: 4, stuck: 0 } }), 'Not finished, 3 of 4 parts done')
  assert.equal(need({ ...card, waitingFor: 'sign-in' }), 'Needs you to sign in')
})

test('the overview counts by the same rule', () => {
  const app = appState({ step: 'done', brief, tasks: [part('T1', 10, { ...both, 'R2.1': 'passed' }), { ...later('T2', 'More'), status: 'stuck' }] })
  assert.deepEqual([cardOf(app, app).proven, cardOf(app, app).parts], [{ done: 2, all: 2 }, { done: 1, all: 2, stuck: 1 }])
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
  assert.deepEqual(readRoute(modelsLink('twosome')), { page: 'models', id: 'twosome' })
  assert.deepEqual(readRoute(modelsLink()), { page: 'models', id: null })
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
