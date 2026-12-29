import type { Brief, CriterionResult, Settings, TaskState } from '@studio/project'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeChoices, choiceOf, onlyModel, theModel } from '../browser/choices.ts'
import { mix, tintOf } from '../browser/colors.ts'
import { notTested, provenRequirements, requirementResult } from '../browser/results.ts'
import { appLink, modelsLink, readRoute } from '../browser/route.ts'
import { companies, dollars, duration, list, need, standing } from '../browser/words.ts'
import { HABIT_BRIEF, later, MODELS, SETTINGS } from '../demo/content.ts'
import { settings as claudeOnly } from './fixture.ts'

const criterion = (id: string, test: Brief['requirements'][number]['criteria'][number]['test'] = 'browser') => ({ id, text: `Text of ${id}`, test })
const brief: Brief = {
  ...HABIT_BRIEF,
  requirements: [
    { ...HABIT_BRIEF.requirements[0]!, id: 'R1', criteria: [criterion('R1.1'), criterion('R1.2')] },
    { ...HABIT_BRIEF.requirements[0]!, id: 'R2', criteria: [criterion('R2.1'), criterion('R2.2', 'by-hand')] },
  ],
}

function part(id: string, hour: number, outcomes: Record<string, CriterionResult['outcome']>): TaskState {
  const criteria = Object.entries(outcomes).map(([id, outcome]) => ({ id, outcome, tests: [], screenshots: [], recording: null }))
  return {
    ...later(id, id), status: 'done',
    evidence: { task: id, title: id, module: 'main', criteria, checks: [], builtBy: { model: 'claude', agentModel: null, attempts: 1 }, costUsd: null, hints: [], finishedAt: `2026-12-29T${hour}:00:00Z` },
  }
}

test('a requirement only counts as shown when every test of it passed', () => {
  const [first] = brief.requirements
  assert.equal(requirementResult(first!, []).outcome, 'open')
  assert.equal(requirementResult(first!, [part('T1', 10, { 'R1.1': 'passed' })]).outcome, 'open')
  assert.equal(requirementResult(first!, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'not-tested' })]).outcome, 'open')
  assert.equal(requirementResult(first!, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'failed' })]).outcome, 'failed')
  assert.equal(requirementResult(first!, [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'passed' })]).outcome, 'passed')
})

test('the newest result counts, whatever the order of the parts', () => {
  const tasks = [part('T2', 12, { 'R1.1': 'failed', 'R1.2': 'passed' }), part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'passed' })]
  assert.equal(requirementResult(brief.requirements[0]!, tasks).outcome, 'failed')
  assert.equal(provenRequirements(brief, tasks), 0)
})

test('what no test has shown stays on the list, also what only a person can judge', () => {
  const tasks = [part('T1', 10, { 'R1.1': 'passed', 'R1.2': 'not-tested', 'R2.1': 'passed', 'R2.2': 'passed' })]
  assert.deepEqual(notTested(brief, tasks), ['Text of R1.2', 'Text of R2.2'])
  assert.equal(provenRequirements(brief, tasks), 1)
})

test('a finished app is only called fully tested when it is', () => {
  const card = { id: 'a', name: 'A', step: 'done', running: false, needsYou: false, look: null, waitingFor: null, parts: null } as const
  assert.equal(standing({ ...card, proven: { done: 4, all: 4 } }), 'Finished, every test passed')
  assert.equal(standing({ ...card, proven: { done: 3, all: 4 } }), 'Finished, 3 of 4 requirements shown to work')
  assert.equal(standing({ ...card, proven: null }), 'Finished')
  assert.equal(need({ ...card, waitingFor: 'sign-in', proven: null }), 'Needs you to sign in')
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
