// Small models keep to an example word by word, so each one has to be right.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Architecture, Brief, LessonDraft, Look, parseAs, Plan, Question, TEXT_PAIRS, toYaml, Verdict } from '@studio/project'
import { briefProblems, planProblems } from '../src/rules.ts'
import { BRIEF_EXAMPLE } from '../src/steps/brief.ts'
import { VERDICT_EXAMPLE } from '../src/steps/dispute.ts'
import { LESSON_EXAMPLE } from '../src/steps/lesson.ts'
import { lookExample } from '../src/steps/look.ts'
import { ARCHITECTURE_EXAMPLE, PLAN_EXAMPLE } from '../src/steps/plan.ts'
import { QUESTION_EXAMPLE } from '../src/steps/questions.ts'

const LOOK = lookExample([{ name: 'One' }, { name: 'Two' }])

for (const [name, schema, example] of [
  ['question', Question, QUESTION_EXAMPLE], ['brief', Brief, BRIEF_EXAMPLE], ['look', Look, LOOK], ['plan', Plan, PLAN_EXAMPLE],
  ['architecture', Architecture, ARCHITECTURE_EXAMPLE], ['verdict', Verdict, VERDICT_EXAMPLE], ['lesson', LessonDraft, LESSON_EXAMPLE], ['lesson that exists', LessonDraft, { coveredBy: 'l1' }],
] as const) {
  test(`the example of a ${name} can be read as it is shown`, () => assert.deepEqual(parseAs(schema, toYaml(example)), example))
}

test('everything that the example of a brief promises has a requirement', () => {
  const { summary, pages, requirements } = BRIEF_EXAMPLE
  assert.match([summary, ...pages.map(({ purpose }) => purpose)].join(), /rehearsal times.*form/i)
  assert.deepEqual(requirements.map(({ title }) => title), ['Ask about joining', 'See the rehearsal times'])
})

test('the examples keep to the rules that come with them', () => {
  const [brief, plan] = [Brief.parse(BRIEF_EXAMPLE), Plan.parse(PLAN_EXAMPLE)]
  assert.deepEqual(briefProblems(brief, null), [])
  assert.deepEqual(planProblems(plan, Architecture.parse(ARCHITECTURE_EXAMPLE), { needed: brief.requirements[0]!.criteria, modules: [], tasks: [], components: [] }), [])
  for (const { name, colors } of LOOK.directions) {
    for (const [on, under] of TEXT_PAIRS) assert.ok(contrast(colors[on], colors[under]) >= 4.5, `${name}: ${on} on ${under}`)
  }
})

function contrast(a: string, b: string): number {
  const light = (color: string) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index]!, 0)
  const [dark, bright] = [light(a), light(b)].toSorted((x, y) => x - y)
  return (bright! + 0.05) / (dark! + 0.05)
}
