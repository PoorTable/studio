import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asBrief, formOf, sameBrief, standingOf, type BriefDraft } from '../browser/brief-draft.ts'
import { HABIT_BRIEF } from '../demo/content.ts'

const changed = { ...HABIT_BRIEF, summary: 'Something else.' }
const draft: BriefDraft = { from: HABIT_BRIEF, kept: null, form: { ...formOf(HABIT_BRIEF), assumptions: 'One\n\n  Two ' } }

test('a form gives back the brief it came from, and tidies up what was typed', () => {
  assert.deepEqual(asBrief(formOf(HABIT_BRIEF)), HABIT_BRIEF)
  assert.deepEqual(asBrief(draft.form!).assumptions, ['One', 'Two'])
  const [first] = HABIT_BRIEF.requirements
  assert.equal(asBrief(formOf({ ...HABIT_BRIEF, requirements: [{ ...first!, text: ' ' }] })).requirements[0]!.text, first!.title)
})

test('the same brief is the same in any order of its fields', () => {
  assert.ok(sameBrief(HABIT_BRIEF, Object.fromEntries(Object.entries(HABIT_BRIEF).reverse()) as typeof HABIT_BRIEF))
  assert.ok(!sameBrief(HABIT_BRIEF, changed))
})

test('unsaved changes are used only with the brief they were made to, and otherwise mentioned', () => {
  const open = { step: 'brief', waiting: { for: 'brief' } } as const
  assert.equal(standingOf(null, { ...open, brief: HABIT_BRIEF }), 'none')
  assert.equal(standingOf(draft, { ...open, brief: HABIT_BRIEF }), 'fits')
  assert.equal(standingOf(draft, { ...open, brief: changed }), 'changed')
  // While Studio works on something else for a moment, such as after a restart.
  assert.equal(standingOf(draft, { step: 'brief', waiting: null, brief: HABIT_BRIEF }), 'later')
  assert.equal(standingOf(draft, { step: 'look', waiting: null, brief: HABIT_BRIEF }), 'approved-without')
  // A form in which nothing was changed holds nothing that could get lost.
  const untouched = { from: HABIT_BRIEF, kept: null, form: formOf(HABIT_BRIEF) }
  assert.equal(standingOf(untouched, { ...open, brief: HABIT_BRIEF }), 'fits')
  assert.equal(standingOf(untouched, { step: 'look', waiting: null, brief: HABIT_BRIEF }), 'none')
  // Sent, although the answer got lost.
  const kept = { from: HABIT_BRIEF, kept: changed, form: null }
  assert.equal(standingOf(kept, { step: 'look', waiting: null, brief: changed }), 'none')
  assert.equal(standingOf(kept, { ...open, brief: changed }), 'none')
})
