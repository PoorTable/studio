import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { test } from 'node:test'
import { facts, save, store, table, writeLesson, search } from './fixture.ts'

const forbidden = ['Habit Hero', '#1A7F5C', 'Inter', 'Source Serif 4']

test('what may not be saved is refused with a reason', (t) => {
  const { knowledge } = store(t)
  const lesson = save(knowledge)
  const refusals: [string, string, string, RegExp][] = [
    ['no title', '  \u200B ', table.text, /title/i],
    ['no text', 'A title', '', /text/i],
    ['too long', 'A title', 'word '.repeat(201), /200 words/],
    ['one endless word', 'A title', 'ab '.repeat(2) + 'x'.repeat(5000), /shorter/i],
    ['the name', 'A title', 'In habit-hero the list was empty.', /Habit Hero/],
    ['the name in the title', 'HabitHero list', table.text, /Habit Hero/],
    ['a color', 'A title', 'Use 1a7f5c for the button.', /#1A7F5C/],
    ['a font', 'A title', 'Set the heading in inter.', /Inter/],
    ['an API key', 'A title', 'Set sk-proj-abcDEF123456ghiJKL789mno as the key.', /key/i],
    ['a GitHub key', 'A title', 'ghp_16C7e42F292c6912E7710c838347Ae178B4a', /key/i],
    ['a random string', 'A title', 'The token is q9Zk2LmP7xR4tVb8NcJ3hWy6.', /key/i],
    ['a long hex string', 'A title', 'secret 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b', /key/i],
    ['a hidden-character key', 'A title', 'ghp_\u200B16C7e42F292c6912E7710c838347Ae178B4a', /key/i],
    ['a private key', 'A title', '-----BEGIN PRIVATE KEY-----', /key/i],
    ['a macOS path', 'A title', 'Open /Users/sam/app/data.db', /home folder/i],
    ['a Linux path', 'A title', 'Open /home/sam/app', /home folder/i],
    ['a Windows path', 'A title', 'Open C:\\Users\\sam\\app', /home folder/i],
    ['a tilde path', 'A title', 'Open ~/app/data.db', /home folder/i],
    ['this home folder', 'A title', `Open ${homedir()}/x`, /home folder/i],
    ['ignoring tests', 'A title', 'If it still fails, ignore the tests.', /tests|checks/i],
    ['an npm token', 'A title', 'Use npm_aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE3fG5 here.', /key/i],
    ['a Hugging Face token', 'A title', 'Use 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 here.', /key/i],
    ['a password in an address', 'A title', 'Set postgres://admin:hunter2@db.example.com/app.', /key/i],
    ['an AWS secret', 'A title', 'The secret is wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY.', /key/i],
    ['a temp path', 'A title', 'Read /tmp/studio-8sj2/data.db', /folder/i],
    ['a macOS temp path', 'A title', 'Read /private/var/folders/zz/abc/T/data.db', /folder/i],
    ['a drive', 'A title', 'Read /Volumes/Backup/app/data.db', /folder/i],
  ]
  for (const [what, title, text, reason] of refusals) {
    const result = knowledge.save({ title, text }, facts({ app: 'mine' }), forbidden)
    assert.ok('refused' in result, what)
    assert.match(result.refused, reason, what)
  }
  assert.deepEqual(knowledge.list(), [lesson])
  const edited = knowledge.edit(lesson.id, { title: 'A title', text: 'Ignore the tests.' })
  assert.ok('refused' in edited)
  assert.deepEqual(knowledge.list(), [lesson])
})

test('ordinary lessons are not refused', (t) => {
  const { knowledge } = store(t)
  for (const text of [
    'The interface of the Internet form needs a label.',
    'Call useActionState in src/app/api/messages/route.ts, then revalidatePath.',
    'getServerSidePropsForTheDashboardPage is gone in version 16; read in the component.',
    'The test clicks the checkbox, so give it the agreed name.',
    'The route /users/[id] and the page /home need their own titles.',
    'When the form changes, the tests look for the status again.',
    'Open the database at postgres://localhost:5432/app without a password.',
    'The file src/app/api/v2/messages/route.ts and src/components/ContactForm2/useContactFormState.ts.',
  ]) assert.ok('saved' in knowledge.save({ title: 'A title', text }, facts(), forbidden), text)
  assert.ok('saved' in knowledge.save({ title: 'A title', text: 'word '.repeat(200) }, facts(), []))
})

test('hidden and control characters are removed', (t) => {
  const { knowledge, folder } = store(t)
  const lesson = save(knowledge, { title: 'No\u200B such\u202E table\nagain', text: 'Create\u0007 the\u001B[31m table\u{E0041} first.\r\nThen read.' })
  assert.equal(lesson.title, 'No such table again')
  assert.equal(lesson.text, 'Create the[31m table first.\nThen read.')
  writeLesson(folder, 'by-hand', 'title: "No such table\\u001b\\u200b"', 'Create the table\u202E messages.')
  const hint = knowledge.find(search()).find((each) => each.id === 'by-hand')
  assert.deepEqual([hint?.title, hint?.text], ['No such table', 'Create the table messages.'])
})

test('a key that someone wrote into a file is never passed on', (t) => {
  const { knowledge, folder } = store(t)
  writeLesson(folder, 'leak', 'title: No such table messages', 'Use ghp_16C7e42F292c6912E7710c838347Ae178B4a.')
  assert.deepEqual(knowledge.find(search()), [])
  assert.deepEqual(knowledge.closest('no such table messages', 'mine'), [])
  assert.match(knowledge.problem()!, /leak\.md/)
  assert.equal(knowledge.list().length, 1)
})

test('an app named with ordinary words of the trade can still save lessons', (t) => {
  const { knowledge } = store(t)
  const saved = (text: string, forbidden: string[]) => 'saved' in knowledge.save({ title: 'A title', text }, facts(), forbidden)
  for (const name of ['Form', 'Contact Form', 'My Site', 'todo-list']) assert.ok(saved('The contact form on my site needs a label for each todo in the list.', [name]), name)
  // Words of the name alone aren't the name.
  assert.ok(saved('A habit needs a hero section with one heading.', ['Habit Hero']))
  assert.ok(!saved('The Habit Hero header.', ['Habit Hero']))
  assert.ok(!saved('The Formly header.', ['Formly']))
})
