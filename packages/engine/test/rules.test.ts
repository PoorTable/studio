import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Architecture, Plan, Requirement } from '@studio/project'
import { briefProblems, describedAgain, openCriteria, planProblems } from '../src/rules.ts'
import { architecture, brief, plan, requirement, task } from './samples.ts'

const problems = (changes: { plan?: Plan; architecture?: Architecture; before?: Architecture; taken?: string[]; components?: string[] } = {}) => planProblems(
  changes.plan ?? plan(), changes.architecture ?? architecture(),
  { needed: openCriteria(null, brief()), modules: changes.before?.modules.map(({ name }) => name) ?? [], tasks: changes.taken ?? [], components: changes.components ?? [] },
)
const says = (list: string[], words: RegExp) => assert.ok(list.some((each) => words.test(each)), `${words} isn't in: ${list.join(' | ')}`)

test('a plan that covers everything once is fine', () => assert.deepEqual(problems(), []))

test('every criterion is covered exactly once', () => {
  says(problems({ plan: plan([task(1)]) }), /R2\.1.*no task/)
  says(problems({ plan: plan([task(1), task(2), task(3, { criteria: ['R2.1'], module: 'part-2' })]) }), /R2\.1.*T2 and T3/)
  says(problems({ plan: plan([task(1), task(2), task(3, { criteria: ['R9.1'], module: 'part-2' })]) }), /T3.*R9\.1/)
})

test('one requirement stays in one task, because it has one test file', () => {
  const two = brief([requirement(1, [{ id: 'R1.1', text: 'a', test: 'browser' }, { id: 'R1.2', text: 'b', test: 'browser' }])])
  const split = plan([task(1), task(2, { criteria: ['R1.2'] })])
  says(planProblems(split, architecture(), { needed: openCriteria(null, two), modules: [], tasks: [], components: [] }), /R1 is split over T1 and T2/)
})

test('modules exist, stay, and never use each other in a circle', () => {
  says(problems({ architecture: architecture(['part-1']) }), /T2.*part-2/)
  says(problems({ before: architecture(['part-0']) }), /part-0 is missing/)
  const uses = (a: string[], b: string[]): Architecture => ({ modules: [{ name: 'part-1', purpose: 'a', uses: a }, { name: 'part-2', purpose: 'b', uses: b }] })
  says(problems({ architecture: uses(['part-2'], ['part-1']) }), /circle/)
  says(problems({ architecture: uses(['part-1'], []) }), /circle/)
  says(problems({ architecture: uses(['nowhere'], []) }), /nowhere/)
  says(problems({ architecture: architecture(['part-1', 'part-2', 'part-2']) }), /part-2 is listed twice/)
  assert.deepEqual(problems({ architecture: uses(['part-2'], []) }), [])
})

test('tasks are small', () => {
  const many = Array.from({ length: 6 }, (_, index) => requirement(index + 1))
  const all = plan([task(1, { criteria: many.map(({ id }) => `${id}.1`) })])
  says(planProblems(all, architecture(), { needed: openCriteria(null, brief(many)), modules: [], tasks: [], components: [] }), /T1.*6 criteria/)
  says(problems({ plan: plan([task(1, { files: Array.from({ length: 7 }, (_, index) => `src/app/p${index}/page.tsx`) }), task(2)]) }), /T1.*7 files/)
})

test('a plan opens nothing outside the pages, and no package from anywhere else', () => {
  says(problems({ plan: plan([task(1, { files: ['src/app/../ui/button.tsx'] }), task(2)]) }), /T1.*src\/app\/\.\.\/ui/)
  for (const name of ['git+ssh://x/y', 'https://x/y.tgz', 'file:../x', '../x', '-g', 'zod@npm:evil@1']) {
    says(problems({ plan: plan([task(1, { packages: [name] }), task(2)]) }), /T1.*package/)
  }
  assert.deepEqual(problems({ plan: plan([task(1, { packages: ['zod', '@scope/date-fns@4.1.0'] }), task(2)]) }), [])
})

test('numbers of earlier tasks are taken, and shared components are used instead of made again', () => {
  says(problems({ taken: ['T1'] }), /T1 is taken.*T2/)
  says(problems({ plan: plan([task(1, { components: ['Button'] }), task(2)]), components: ['Button'] }), /Button/)
})

test('a brief keeps its requirements small', () => {
  const criteria = Array.from({ length: 6 }, (_, index) => ({ id: `R1.${index + 1}`, text: 'x', test: 'browser' as const }))
  says(briefProblems(brief([requirement(1, criteria)]), null), /R1.*6/)
  assert.deepEqual(briefProblems(brief(), null), [])
})

test('a change adds or changes at least one criterion, and only those are planned', () => {
  const before = brief()
  says(briefProblems(brief(), before), /criterion/)
  const after = brief([requirement(1), requirement(2, [{ id: 'R2.1', text: 'Now it is blue', test: 'browser' }]), requirement(3)])
  assert.deepEqual(briefProblems(after, before), [])
  assert.deepEqual(openCriteria(before, after).map(({ id }) => id), ['R2.1', 'R3.1'])
  assert.deepEqual(openCriteria(null, before).map(({ id }) => id), ['R1.1', 'R2.1'])
})

test('an id that is used for something else starts over, also where a criterion says the same as before', () => {
  const before = brief([requirement(1), requirement(2)])
  const ids = (changes: Partial<Requirement>) => {
    const after = brief([requirement(1), { ...requirement(2), ...changes }])
    return [openCriteria(before, after).map(({ id }) => id), describedAgain(before, after)]
  }
  assert.deepEqual(ids({ title: 'Recipes', text: 'I want recipes' }), [['R2.1'], []])
  assert.deepEqual(ids({ text: 'I want part 2 on every page' }), [[], ['R2.1']])
  assert.deepEqual(ids({ title: 'Part two' }), [[], []])
})
