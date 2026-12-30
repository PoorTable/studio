import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { writeYaml } from '../../project/src/index.ts'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { writeReports } from '../src/index.ts'
import { amend, brief, commit, example, git, put, read, result } from './fixture.ts'

const INDEX = 'studio/evidence/index.html'
const T1 = 'studio/evidence/T1/index.html'
const T2 = 'studio/evidence/T2/index.html'
const PHONE = 'studio/evidence/T1/shots/phone.png'
const words = (html: string) => html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
const green = (project: string) => read(project, INDEX).includes('class="verdict passed"')

type Change = Parameters<typeof example>[1]

async function report(t: { after(work: () => void): void }, change?: Change) {
  const made = await example(t, change)
  await writeReports(made.project)
  return { ...made, index: () => words(read(made.project, INDEX)) }
}

for (const which of ['criterion', 'requirement'] as const) {
  test(`a ${which} that was reworded after its test is not proven`, async (t) => {
    const { project } = await example(t)
    const changed = brief()
    const [requirement] = changed.requirements
    if (which === 'criterion') requirement!.criteria[0]!.text = 'Paying by card works and sends a receipt'
    else requirement!.text = 'Sell things'
    await writeYaml(join(project, 'studio/brief.yaml'), changed)
    commit(project)
    await writeReports(project)
    assert.ok(!green(project))
    assert.match(words(read(project, INDEX)), /changed since it was tested/)
  })
}

test('a result that does not say what was tested proves nothing', async (t) => {
  const { project, index } = await report(t, ({ results }) => {
    results[0]!.words = {}
  })
  assert.ok(!green(project))
  assert.match(index(), /doesn't say what was tested/)
})

test('every page says which commit the proof is for', async (t) => {
  const { project, hash } = await report(t)
  assert.ok(green(project))
  for (const page of [INDEX, T1, T2]) assert.match(words(read(project, page)), new RegExp(`The proof is for commit ${hash.slice(0, 12)}`))
})

for (const [name, change] of [
  ['committed', (project: string) => { put(project, 'src/app/page.tsx', 'broken'); commit(project) }],
  ['not committed', (project: string) => put(project, 'src/app/page.tsx', 'broken')],
  ['new', (project: string) => put(project, 'src/app/new.tsx', 'new')],
  ['removed', (project: string) => rmSync(join(project, 'src/app/page.tsx'))],
] as const) {
  test(`when a file of the project is ${name} after the proof, it is for an earlier state`, async (t) => {
    const { project } = await example(t)
    change(project)
    await writeReports(project)
    assert.ok(!green(project))
    for (const page of [INDEX, T1, T2]) assert.match(words(read(project, page)), /for an earlier state/)
    assert.match(words(read(project, INDEX)), /src\/app\/(page|new)\.tsx/)
    assert.match(words(read(project, INDEX)), /Not everything is proven/)
  })
}

test("Studio's own commits after the result, and files that Git ignores, change nothing", async (t) => {
  const { project } = await example(t)
  await writeReports(project)
  put(project, 'studio/notes.md', 'later')
  commit(project, 'Write the reports')
  put(project, '.DS_Store', 'finder')
  put(project, 'src/.DS_Store', 'finder')
  put(project, '.git/info/exclude', '/node_modules/\n')
  put(project, 'node_modules/x/index.js', 'x')
  await writeReports(project)
  assert.ok(green(project), words(read(project, INDEX)))
})

test('the newest result says which state the whole project was checked in', async (t) => {
  const { project } = await example(t, ({ results }) => results.pop())
  put(project, 'src/features/ticks.ts', 'ticks')
  const second = result('T2', 'R2.1')
  second.words = { R2: brief().requirements[1]!.text, 'R2.1': brief().requirements[1]!.criteria[0]!.text }
  const { addResult } = await import('./fixture.ts')
  addResult(project, second)
  const hash = commit(project)
  await writeReports(project)
  assert.ok(green(project), words(read(project, INDEX)))
  assert.match(words(read(project, T1)), new RegExp(`The proof is for commit ${hash.slice(0, 12)}`))
})

for (const [name, break_] of [
  ['emptied', (project: string) => { put(project, PHONE, ''); amend(project) }],
  ['no picture', (project: string) => { put(project, PHONE, 'hello'); amend(project) }],
  ['replaced after the commit', (project: string) => put(project, PHONE, Buffer.from('\x89PNG\r\n\x1a\nother', 'latin1'))],
  ['replaced in a later commit', (project: string) => { put(project, PHONE, Buffer.from('\x89PNG\r\n\x1a\nother', 'latin1')); commit(project) }],
  ['not in Git', (project: string) => { git(project, 'rm', '-q', '--cached', PHONE); git(project, 'commit', '-q', '--amend', '-m', 'without it') }],
] as const) {
  test(`a screenshot that is ${name} does not count`, async (t) => {
    const { project } = await example(t)
    break_(project)
    await writeReports(project)
    assert.ok(!green(project))
    assert.doesNotMatch(read(project, T1), /src="\.\/shots\/phone\.png"/)
    assert.match(words(read(project, INDEX)), /There is no screenshot at 390 px/)
  })
}

test('JPEG and WebP count too', async (t) => {
  const { project } = await example(t)
  put(project, PHONE, Buffer.from('\xff\xd8\xff\xe0 jpeg', 'latin1'))
  put(project, 'studio/evidence/T1/shots/desktop.png', Buffer.from('RIFF\x10\0\0\0WEBPVP8 ', 'latin1'))
  amend(project)
  await writeReports(project)
  assert.ok(green(project), words(read(project, INDEX)))
})

test('a recording never counts, whatever is wrong with it', async (t) => {
  const { project } = await report(t, ({ results }) => {
    results[0]!.criteria[0]!.recording = '../../brief.yaml'
  })
  assert.ok(green(project))
  assert.match(read(project, T1), /class="problem"/)
})

test('a check that says it passed and lists failures has failed', async (t) => {
  const { project, index } = await report(t, ({ results }) => {
    results[1]!.checks[4] = { check: 'unit', outcome: 'passed', failures: ['one test failed'], ms: 1 }
  })
  assert.match(read(project, INDEX), /class="verdict failed"/)
  assert.match(index(), /The unit check failed/)
})

test('a test without a name is no test', async (t) => {
  const { project, index } = await report(t, ({ results }) => {
    results[0]!.criteria[0]!.tests = ['  ']
  })
  assert.ok(!green(project))
  assert.match(index(), /No test covers it/)
})

test('a result of a task that is not in the plan proves nothing, and is named', async (t) => {
  const { project, index } = await report(t, ({ plan }) => {
    plan.tasks.pop()
  })
  assert.ok(!green(project))
  assert.match(index(), /T2 It isn't in the plan, so its result proves nothing/)
  assert.match(index(), /R2\.1 .*Nothing has tested it yet/)
})

test('a damaged result may hide a newer one, so what its task covers is not proven', async (t) => {
  const { project } = await example(t, ({ plan }) => {
    plan.tasks.push({ ...structuredClone(plan.tasks[0]!), id: 'T3' })
  })
  put(project, 'studio/evidence/T3/result.json', '{')
  commit(project)
  await writeReports(project)
  const card = /<article id="R1">[^]*?<\/article>/.exec(read(project, INDEX))![0]
  assert.match(words(card), /Proof missing/)
  assert.doesNotMatch(card, /class="status passed"/)
})

test('a part for a person to judge is neither passed nor failed', async (t) => {
  const { project, index } = await report(t, ({ brief, results }) => {
    brief.requirements[0]!.criteria.push({ id: 'R1.2', text: 'It feels calm', test: 'by-hand' })
    results[0]!.criteria.push({ id: 'R1.2', outcome: 'not-tested', tests: [], screenshots: [], recording: null })
  })
  const html = read(project, INDEX)
  assert.match(html, /class="verdict by-hand"/)
  assert.match(html, /<h2[^>]*>By hand/)
  assert.doesNotMatch(html, /class="verdict (passed|failed)"|class="gaps (failed|not-tested)"/)
  assert.match(index(), /for you to judge/)
  assert.match(index(), /R1 Habits By hand/)
})

test('a part for a person that nothing was built for is not tested', async (t) => {
  const { project, index } = await report(t, ({ brief }) => {
    brief.requirements[0]!.criteria.push({ id: 'R1.2', text: 'It feels calm', test: 'by-hand' })
  })
  assert.match(read(project, INDEX), /class="verdict not-tested"/)
  assert.match(index(), /R1\.2 .*Nothing was built for it as it's written now/)
})

test('a git that the project brings is never run', async (t) => {
  const { project } = await example(t)
  const marker = join(tempFolder(t), 'ran')
  const bin = join(project, 'node_modules/.bin')
  put(project, 'node_modules/.bin/git', `#!/bin/sh\ntouch '${marker}'\n`)
  chmodSync(join(bin, 'git'), 0o755)
  setEnv(t, { PATH: `${bin}${delimiter}${process.env.PATH}` })
  await writeReports(project)
  assert.ok(!existsSync(marker))
})

test('a file name with half a character is refused, and every page is still written', async (t) => {
  const { project } = await example(t, ({ results }) => {
    results[0]!.criteria[0]!.screenshots[0]!.file = 'shots/\uD800.png'
  })
  put(project, 'studio/evidence/T1/shots/\uFFFD.png', 'x')
  assert.equal((await writeReports(project)).length, 3)
  assert.match(read(project, T1), /class="problem"/)
})

test('a page that cannot be written leaves no other page with old content', async (t) => {
  const { project } = await example(t)
  await writeReports(project)
  rmSync(join(project, T1))
  mkdirSync(join(project, T1))
  put(project, 'src/app/page.tsx', 'broken')
  await assert.rejects(writeReports(project), /T1\/index\.html/)
  for (const page of [INDEX, T2]) assert.match(words(read(project, page)), /for an earlier state/)
})
