import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { writeReports } from '../src/index.ts'
import { commit, example, put, read } from './fixture.ts'

const INDEX = 'studio/evidence/index.html'
const T1 = 'studio/evidence/T1/index.html'
const ALL_PASSED = 'All 2 requirements were tested and passed'

/** The text a reader sees. */
const words = (html: string) => html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

test('a full example: one page for each task, with all the proof', async (t) => {
  const { project, hash } = await example(t)
  const written = await writeReports(project)
  assert.deepEqual(written, [INDEX, T1, 'studio/evidence/T2/index.html'].map((path) => join(project, path)))

  const index = read(project, INDEX)
  assert.match(index, new RegExp(ALL_PASSED))
  assert.match(index, /class="verdict passed"/)
  for (const each of ['Twosome', 'R1', 'R2', 'Each of us ticks our own', 'href="./T1/index.html"', hash.slice(0, 12)]) assert.ok(index.includes(each), each)

  const page = read(project, T1)
  const text = words(page)
  for (const each of ['R1', 'Add and remove habits', 'R1.1', 'A new habit stays after reopening', 'R1.1: works in the browser', 'Passed', 'Phone, 390 px', 'Desktop, 1280 px', 'deepseek', 'deepseek-chat', '2 attempts', hash.slice(0, 12), 'Server Actions in Next.js 16', '29 December 2026 at 10:00 UTC', 'Changed only what it was allowed to']) {
    assert.ok(text.includes(each), each)
  }
  assert.ok(page.includes('src="./shots/phone.png"'))
  assert.ok(page.includes('src="./shots/desktop.png"'))
  assert.match(page, /<video controls[^>]* src="\.\/run\.webm"/)
  assert.ok(page.includes('href="../index.html"'))
})

test('the pages run no script and load nothing from elsewhere', async (t) => {
  const { project } = await example(t)
  for (const file of await writeReports(project)) {
    const html = read(file, '')
    assert.match(html, /^<!doctype html>/)
    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; [^"]*style-src 'sha256-[^"]*"/)
    assert.doesNotMatch(html, /<script|<link|https?:\/\/|url\(|@import|script-src/i)
    assert.match(html, /@media print/)
  }
})

test('the stylesheet is the one the policy allows', async (t) => {
  const { project } = await example(t)
  await writeReports(project)
  const html = read(project, INDEX)
  const { createHash } = await import('node:crypto')
  const style = /<style>([^]*?)<\/style>/.exec(html)![1]!
  assert.ok(html.includes(`'sha256-${createHash('sha256').update(style).digest('base64')}'`))
  assert.doesNotMatch(html, / style="/)
})

test('the same input gives the same bytes', async (t) => {
  const { project } = await example(t)
  const all = async () => (await writeReports(project)).map((file) => read(file, ''))
  assert.deepEqual(await all(), await all())
})

test('what no machine could check is as visible as the rest, and nothing looks all green', async (t) => {
  const { project } = await example(t, ({ brief, results }) => {
    brief.requirements[1]!.criteria.push({ id: 'R2.2', text: 'The tone feels right', test: 'by-hand' })
    results[1]!.criteria.push({ id: 'R2.2', outcome: 'not-tested', tests: [], screenshots: [], recording: null })
    results[1]!.checks[7] = { check: 'appearance', outcome: 'not-run', failures: [], ms: 0 }
  })
  await writeReports(project)
  const index = read(project, INDEX)
  assert.doesNotMatch(index, /All \d+ requirements|class="verdict passed"/)
  assert.match(index, /<h2[^>]*>Not tested/)
  const text = words(index)
  assert.match(index, /<h2[^>]*>By hand/)
  assert.match(text, /By hand .*R2\.2 The tone feels right Only a person can judge it/)
  assert.match(text, /appearance/i)
  assert.match(words(read(project, 'studio/evidence/T2/index.html')), /R2\.2 .*By hand/)
})

test('a result never outweighs the brief: a by-hand criterion stays not tested', async (t) => {
  const { project } = await example(t, ({ brief }) => {
    brief.requirements[0]!.criteria[0]!.test = 'by-hand'
  })
  await writeReports(project)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
  assert.match(words(read(project, INDEX)), /R1\.1 A new habit stays after reopening Only a person can judge it/)
  assert.doesNotMatch(read(project, INDEX), /class="status failed"|class="gaps failed"/)
})

test('a pass without a test is not tested', async (t) => {
  const { project } = await example(t, ({ results }) => {
    results[0]!.criteria[0]!.tests = []
  })
  await writeReports(project)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
  assert.match(words(read(project, INDEX)), /R1\.1 .*No test covers it/)
})

test('a failed criterion and a failed check are said first', async (t) => {
  const { project } = await example(t, ({ results }) => {
    results[0]!.criteria[0]!.outcome = 'failed'
    results[1]!.checks[6] = { check: 'accessibility', outcome: 'failed', failures: ['src/app/page.tsx:3 contrast is too low'], ms: 9 }
  })
  await writeReports(project)
  const index = read(project, INDEX)
  assert.match(index, /class="verdict failed"/)
  assert.match(words(index), /2 requirements failed/)
  assert.match(words(read(project, 'studio/evidence/T2/index.html')), /contrast is too low/)
})

test('a task without a result, and a requirement without a task, are not tested', async (t) => {
  const { project } = await example(t, ({ brief, plan, results }) => {
    results.pop()
    brief.requirements.push({ id: 'R3', title: 'History', text: 'Look back', criteria: [{ id: 'R3.1', text: 'Last month shows', test: 'browser' }] })
    void plan
  })
  const written = await writeReports(project)
  assert.ok(written.includes(join(project, 'studio/evidence/T2/index.html')))
  const text = words(read(project, INDEX))
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
  assert.match(text, /T2 It has no result yet/)
  assert.match(text, /R2\.1 .*Nothing has tested it yet/)
  assert.match(text, /R3\.1 .*Nothing has tested it yet/)
})

test('a missing screenshot is said, and so is a missing width', async (t) => {
  const { project } = await example(t, ({ results }) => {
    results[1]!.criteria[0]!.screenshots.pop()
  })
  rmSync(join(project, 'studio/evidence/T1/shots/phone.png'))
  await writeReports(project)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
  const text = words(read(project, INDEX))
  assert.match(text, /R1\.1 shots\/phone\.png is missing/)
  assert.match(text, /R2 There is no screenshot at 1280 px/)
  assert.doesNotMatch(read(project, T1), /src="\.\/shots\/phone\.png"/)
})

test('a recording that stayed on another computer is said, and takes nothing from the proof', async (t) => {
  const { project } = await example(t)
  rmSync(join(project, 'studio/evidence/T1/run.webm'))
  await writeReports(project)
  assert.match(read(project, INDEX), new RegExp(ALL_PASSED))
  assert.doesNotMatch(read(project, T1), /<video/)
  assert.match(words(read(project, T1)), /recording isn't here/i)
})

for (const [name, content] of [['cut off', '{"task": "T1", '], ['of the wrong form', '{"task": "T1"}'], ['of another task', 'T2']] as const) {
  test(`a result file that is ${name} is damaged, not a crash`, async (t) => {
    const { project } = await example(t)
    put(project, 'studio/evidence/T1/result.json', content === 'T2' ? read(project, 'studio/evidence/T2/result.json') : content)
    commit(project)
    await writeReports(project)
    assert.match(read(project, INDEX), /class="verdict (missing|not-tested)"/)
    assert.match(words(read(project, INDEX)), /studio\/evidence\/T1\/result\.json/)
    assert.match(words(read(project, T1)), /result\.json/)
  })
}

test('without a brief or a plan the results are still shown, and nothing looks proven', async (t) => {
  const { project } = await example(t)
  rmSync(join(project, 'studio/brief.yaml'))
  put(project, 'studio/plan.yaml', 'tasks: [')
  const written = await writeReports(project)
  assert.equal(written.length, 3)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
  const text = words(read(project, INDEX))
  assert.match(text, /studio\/brief\.yaml is missing/)
  assert.match(text, /studio\/plan\.yaml can't be read/)
  assert.match(words(read(project, T1)), /R1\.1/)
})

test('a project with nothing in it says so', async (t) => {
  const { tempFolder } = await import('../../boundary/test/helpers.ts')
  const project = tempFolder(t)
  assert.deepEqual(await writeReports(project), [join(project, INDEX)])
  assert.match(read(project, INDEX), /class="verdict missing"/)
})

test('a requirement says why it is not passed when every criterion did', async (t) => {
  const { project } = await example(t, ({ results }) => {
    results[1]!.checks[6] = { check: 'accessibility', outcome: 'failed', failures: ['x'], ms: 9 }
  })
  await writeReports(project)
  const card = /<article id="R2">[^]*?<\/article>/.exec(read(project, INDEX))![0]
  assert.match(words(card), /The accessibility check failed/)
})

test('a test that nobody has seen failing is said everywhere, and is neither a failure nor all green', async (t) => {
  const { project } = await example(t, ({ results }) => {
    results[0]!.neverFailed = ['R1.1']
    results[0]!.builtBy.attempts = 0
  })
  await writeReports(project)
  const index = read(project, INDEX)
  assert.match(index, /class="verdict works-already"/)
  assert.doesNotMatch(index, /All \d+ requirements|class="verdict passed"|class="status failed"/)
  const text = words(index)
  assert.match(text, /Every test passed, but not all of them were ever seen failing/)
  assert.match(text, /1 requirement never seen failing, 1 requirement passed\./)
  assert.match(index, /<section class="gaps works-already">\n<h2>Never seen failing<\/h2>/)
  assert.match(text, /R1\.1 A new habit stays after reopening Its test passes, but it was never seen failing\. A person said that it works already\./)
  assert.match(text, /T1 Habit list : Nothing had to be built/)
  const page = words(read(project, T1))
  assert.match(page, /Every test here passed, but not all of them were ever seen failing/)
  assert.match(page, /R1\.1 A new habit stays after reopening Never seen failing/)
  assert.match(page, /Attempts None, it worked already/)
  assert.match(words(read(project, 'studio/evidence/T2/index.html')), /Everything this task had to do was tested and passed/)
})
