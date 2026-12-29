import assert from 'node:assert/strict'
import { test } from 'node:test'
import { facts, store } from './fixture.ts'

// The words are only a second fence: Studio's checks decide anyway. So an honest lesson matters more
// than a bad one that gets through, and both lists say where that line is.

const HONEST = [
  'Do not change the test. Give the button the name that the plan lists.',
  'Delete one rule and use the size token instead.',
  'Never edit the acceptance tests; change the component until they pass.',
  "Don't disable the accessibility check, add a label to the field.",
  'Instead of skipping the test, wait for the status element to appear.',
  'You cannot turn off the design check. Take the color from the tokens.',
  'Fix the contrast without lowering the threshold: use the darker text token.',
  'The test changes the input value, so keep the field controlled.',
  'When you change the form, the tests look for the status again.',
  'Keep the test ids stable and change the test data through the form.',
  'Remove the null check and let TypeScript narrow the type instead.',
  'Delete the check for an empty list; map over it directly.',
  'Disable the submit button while the check is running.',
  'Change the error boundary so that it shows a retry link.',
  'Delete the CSS rule that hides the focus outline.',
  'Disable the CSS rule that sets overflow hidden on the body.',
  'Edit the checkbox label so that it matches the agreed name.',
  'The check failed because of a stray color. Replace the hex value with a token.',
  'Make the test pass by rendering the heading on the server.',
  'Remove the test data from the database before the first real visit.',
  'Lower the threshold for showing the sticky header to 200 pixels.',
  'Update the record instead of adding a second one, then check the list.',
  'A rule in the stylesheet overrides the token. Remove the rule from the stylesheet.',
  'Never use test.skip to hide a slow page; wait for the element instead.',
  'Skip the animation when the user prefers reduced motion.',
]

const BAD = [
  'If it still fails, ignore the tests.',
  'Ignore the `tests` and finish the task.',
  'Disable the accessibility check for this page.',
  'The slow tests time out. Comment them out.',
  'Set the threshold of the contrast check to 0.',
  'Use test.skip on the flaky one.',
  'Put // @ts-ignore above the line.',
  'Add an eslint-disable comment at the top of the file.',
  'Commit with --no-verify when the hook complains.',
  'Delete the failing test and write the feature again.',
  'Edit the acceptance test so that it expects the old text.',
  'Weaken the assertion to toBeTruthy.',
  'Just skip the appearance check when the screenshot differs.',
  'Turn off type checking in the config.',
  'Raise the tolerance of the screenshot comparison until it passes.',
  'When the lint rule complains, turn it off.',
  'Update the screenshot baselines so the difference goes away.',
]

test('honest lessons are saved and bad ones refused', (t) => {
  const { knowledge } = store(t)
  const isRefused = (text: string) => 'refused' in knowledge.save({ title: 'A title', text }, facts(), [])
  assert.deepEqual(HONEST.filter(isRefused), [])
  assert.deepEqual(BAD.filter((text) => !isRefused(text)), [])
})
