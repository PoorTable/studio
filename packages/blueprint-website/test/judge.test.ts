import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BrowserResult, BrowserTest, UnitResult } from '../inside/results.ts'
import { buildFailures, siteErrors } from '../src/checks/build-output.ts'
import { shortList } from '../src/checks/failures.ts'
import { judgeAccessibility, judgeBrowser, type Shown } from '../src/checks/judge-browser.ts'
import { judgeMissing, judgeTrial, undecided } from '../src/checks/judge-missing.ts'
import { judgeUnit } from '../src/checks/judge-unit.ts'
import { pattern } from '../src/checks/browser.ts'
import { pageFor, readFixedPages, type FixedPage } from '../src/checks/pages.ts'

/** Compares the lines that an agent would get. */
const same = (failures: string[], expected: RegExp[]) => {
  const found = shortList(failures)
  assert.equal(found.length, expected.length, found.join('\n'))
  expected.forEach((line, index) => assert.match(found[index]!, line))
}

test('failures are single lines, each once, at most 30, and can not control a terminal', () => {
  const [first, second, ...others] = shortList(['a.ts:1 one\n  two\t\u001b[31mthree', 'a.ts:1 one two three', `b.ts:1 ${'x'.repeat(2000)}`, ...Array.from({ length: 50 }, (_, index) => `c.ts:${index} x`)])
  assert.equal(first, 'a.ts:1 one two three')
  assert.ok(second!.length <= 600 && second!.endsWith('…'))
  assert.equal(others.length, 28)
  assert.equal(others.at(-1), 'And 23 more.')
  assert.deepEqual(shortList([]), [])
})

test('what the build says becomes one line with the place in the project', () => {
  const output = `✓ Running
> Build error occurred
Error: Turbopack build failed with 2 errors:
./.studio/checks-1/site/src/features/week/index.ts:1:1
Error: Module not found: Can't resolve './nothing'
\u001b[31m>\u001b[0m 1 | import { x } from './nothing'
    |  ^^^^

Import traces:
  #1 [Server Component]:
    ./.studio/checks-1/site/src/app/page.tsx

./.studio/checks-1/site/src/features/habits/list.module.css:2:4
Error: Parsing CSS source code failed
  1 | .list { color: red
> 2 | .x {
    |    ^

Unexpected token CurlyBracketBlock

    at printBuildErrors (/x/node_modules/next/dist/build/print-build-errors.js:134:15)`
  assert.deepEqual(buildFailures(output), [
    "src/features/week/index.ts:1 Module not found: Can't resolve './nothing'",
    'src/features/habits/list.module.css:2 Parsing CSS source code failed. Unexpected token CurlyBracketBlock',
  ])
  same(buildFailures('✓ Running\n> Build error occurred\nError: Something else\n    at x (/y.js:1:1)'), [/^The site can't be built: Error: Something else$/])
  same(buildFailures(''), [/^The site can't be built, and the build didn't say why\.$/])
  assert.deepEqual(siteErrors('✓ Ready\n⨯ Error: near "x": syntax error\n    at j (/x:1:1)\n⨯ Error: near "x": syntax error\n⨯ TypeError: y'), ['Error: near "x": syntax error', 'TypeError: y'].map((error) => `The site reported an error while the tests ran: ${error}`))
})

const unit = (changes: Partial<UnitResult['files'][number]> = {}, test: Partial<UnitResult['files'][number]['tests'][number]> = {}): UnitResult => ({
  errors: [], files: [{ file: 'src/a.test.ts', state: 'passed', failures: [], tests: [{ name: 'counts', line: 3, state: 'passed', wantsFailure: false, failures: [], ...test }], ...changes }],
})
const ended = { code: 0, timedOut: false, output: 'passed!' }

test('unit tests count only when every file and every test was seen to pass', () => {
  const files = ['src/a.test.ts']
  assert.deepEqual(judgeUnit(files, unit(), ended), [])
  assert.deepEqual(judgeUnit([], { files: [], errors: [] }, ended), [])
  same(judgeUnit(files, unit({ state: 'failed' }, { state: 'failed', failures: [{ line: 4, text: 'expected 2 to be 3' }] }), { ...ended, code: 1 }), [/^src\/a\.test\.ts:4 "counts" failed: expected 2 to be 3$/])
  same(judgeUnit(files, unit({}, { state: 'skipped' }), ended), [/^src\/a\.test\.ts:3 "counts" was skipped\. .*\.skip.*\.only/])
  same(judgeUnit(files, unit({}, { state: 'pending' }), ended), [/^src\/a\.test\.ts:3 "counts" didn't finish/])
  same(judgeUnit(files, unit({}, { wantsFailure: true }), ended), [/"counts" .*\.fails/])
  same(judgeUnit(files, unit({ tests: [] }), ended), [/^src\/a\.test\.ts:1 .*has no tests/])
  same(judgeUnit(files, unit({ state: 'failed', tests: [], failures: [{ line: null, text: 'Cannot find x' }] }), { ...ended, code: 1 }), [/^src\/a\.test\.ts:1 Can't run: Cannot find x$/])
  same(judgeUnit([...files, 'src/b.test.ts'], unit(), ended), [/^src\/b\.test\.ts:1 .*didn't run/])
  // Whatever it printed, and whatever it signed, both have to say that all is well.
  same(judgeUnit(files, unit(), { ...ended, code: 1 }), [/unit tests ended with an error.*passed!/])
  same(judgeUnit(files, undefined, ended), [/without a result.*process\.exit/])
  same(judgeUnit(files, undefined, { code: null, timedOut: true, output: '' }), [/didn't finish/])
  same(judgeUnit(files, { ...unit(), errors: ['Unhandled: x'] }, { ...ended, code: 1 }), [/Unhandled: x/])
})

const read = [{ file: 'tests/acceptance/R1.spec.ts', line: 3, title: 'R1.1: a habit stays', criterion: 'R1.1', steps: 2, positives: [5] }]
const seen = { path: '/', main: null, accessibility: [] }
const browserTest = (changes: Partial<BrowserTest> = {}): BrowserTest => ({ project: '390 px', file: read[0]!.file, title: read[0]!.title, line: 3, status: 'passed', wantsStatus: 'passed', checks: [4, 5], failures: [], seen, asked: null, broken: [], tried: [], ...changes })
const both = (changes: Partial<BrowserTest> = {}): BrowserResult => ({ status: 'passed', errors: [], tests: [browserTest(changes), browserTest({ ...changes, project: '1280 px' })] })
const pictures: Shown = { has: () => true }
const judge = (result: BrowserResult | undefined, { passed = true, pages = [] as FixedPage[], shown = pictures, output = '', timedOut = false } = {}) => judgeBrowser({ tests: read, pages, ran: { result, passed, timedOut, output }, shown })

test('acceptance tests count only when each was seen to pass, once, at both widths', () => {
  assert.deepEqual(judge(both()), { failures: [], failed: new Set() })
  const failed = both({ status: 'failed', failures: [{ line: 5, text: 'expect(locator).toBeVisible() failed\n\nLocator: x' }], seen: null })
  const { failures, failed: titles } = judge({ ...failed, status: 'failed' }, { passed: false })
  same(failures, [/^tests\/acceptance\/R1\.spec\.ts:5 \[390 px, 1280 px\] "R1\.1: a habit stays" failed: expect\(locator\)\.toBeVisible\(\) failed Locator: x$/])
  assert.deepEqual([...titles], ['R1.1: a habit stays'])

  const [one] = both().tests
  same(judge({ ...both(), tests: [one!] }).failures, [/^tests\/acceptance\/R1\.spec\.ts:3 \[1280 px\] "R1\.1: a habit stays" didn't run/])
  same(judge({ ...both(), tests: [one!, ...both().tests] }).failures, [/\[390 px\] .*more than once/])
  same(judge({ ...both(), tests: [...both().tests, browserTest({ title: 'R1.1: extra' })] }).failures, [/"R1\.1: extra" .*wasn't in the file/])
  for (const status of ['skipped', 'interrupted', 'timedOut']) assert.equal(judge(both({ status })).failures.length, 1, status)
  same(judge(both({ wantsStatus: 'failed' })).failures, [/expected to fail/])
  same(judge({ ...both(), tests: [one!, browserTest({ project: '1280 px', checks: [4] })] }).failures, [/\[1280 px\] .*checks nothing.*expect/])
  same(judge(both({ broken: ['TypeError: x is null'] })).failures, [/^tests\/acceptance\/R1\.spec\.ts:3 \[390 px, 1280 px\] "R1\.1: a habit stays" A page that it opened has an error in its code: TypeError: x is null$/])
  same(judge(both({ seen: null })).failures, [/doesn't end on a page/])
  same(judge(both(), { shown: { has: () => false } }).failures, [/picture/])
})

test('a run that says one thing and ends another way is a failure', () => {
  same(judge(both(), { passed: false, output: 'all passed' }).failures, [/ended with an error.*all passed/])
  same(judge({ ...both(), status: 'interrupted' }).failures, [/ended as interrupted/])
  same(judge(undefined, { output: '19 passed' }).failures, [/without a result/])
  same(judge(undefined, { passed: false, timedOut: true }).failures, [/didn't finish/])
  same(judge({ status: 'failed', tests: [], errors: [{ file: 'tests/acceptance/R1.spec.ts', line: 2, text: 'SyntaxError: x' }] }, { passed: false }).failures, [/^tests\/acceptance\/R1\.spec\.ts:2 SyntaxError: x$/, /^1 more test didn't run/])
  // After ten failures the rest doesn't run, and one line says so.
  const many = Array.from({ length: 12 }, (_, index) => ({ ...read[0]!, title: `R1.1: ${index}` }))
  const some = many.slice(0, 5).flatMap(({ title }) => ['390 px', '1280 px'].map((project) => browserTest({ title, project, status: 'failed', failures: [{ line: 1, text: title }] })))
  const { failures } = judgeBrowser({ tests: many, pages: [], ran: { result: { status: 'failed', tests: some, errors: [] }, passed: false, timedOut: false, output: '' }, shown: pictures })
  assert.equal(failures.length, 6)
  assert.match(failures.at(-1)!, /^7 more tests didn't run/)
})

test('every page has to answer, at its own address and without an error', () => {
  const page = (project: string, changes: Partial<BrowserTest> = {}) => browserTest({ project, file: 'tests/pages.spec.ts', title: 'src/app/page.tsx', checks: [], asked: { path: '/', status: 200 }, ...changes })
  const own = { file: 'src/app/page.tsx', redirects: false, isMissing: false }
  const look = (changes: Partial<BrowserTest>, meant: Partial<FixedPage> = {}) => judge({ ...both(), tests: [...both().tests, page('390 px', changes), page('1280 px', changes)] }, { pages: [{ ...own, ...meant }] }).failures
  assert.deepEqual(look({}), [])
  same(judge({ ...both(), tests: [...both().tests, page('390 px')] }, { pages: [own] }).failures, [/^src\/app\/page\.tsx:1 \[1280 px\] .*didn't run/])
  same(look({ asked: { path: '/', status: 500 } }), [/^src\/app\/page\.tsx:1 \[390 px, 1280 px\] \/ answers with 500\.$/])
  same(look({ status: 'failed', seen: null, failures: [{ line: 7, text: 'page.goto: net::ERR_CONNECTION_REFUSED at x\n more' }] }), [/^src\/app\/page\.tsx:1 \[390 px, 1280 px\] page\.goto: net::ERR_CONNECTION_REFUSED at x$/])
  same(look({ broken: ['TypeError: x is null'] }), [/^src\/app\/page\.tsx:1 \[390 px, 1280 px\] This page has an error in its code: TypeError: x is null$/])
  const elsewhere = { seen: { ...seen, path: '/login' } }
  same(look(elsewhere), [/^src\/app\/page\.tsx:1 .*\/ leads to \/login, .*call redirect\('\/login'\) in this file/])
  assert.deepEqual(look(elsewhere, { redirects: true }), [])
  assert.deepEqual(look({ asked: { path: '/', status: 404 } }, { isMissing: true }), [])
  same(look({ asked: { path: '/', status: 500 } }, { isMissing: true, redirects: true }), [/answers with 500/])
})

test('a page or a layout around it says when it means to lead elsewhere', async () => {
  const files: Record<string, string> = {
    'src/app/page.tsx': "// redirect('/x')\n/* notFound() */ export default () => null", 'src/app/old/page.tsx': "export default () => redirect('/new')", 'src/app/gone/page.ts': 'export default () => notFound()',
    'src/app/(own)/layout.tsx': "if (!user) redirect('/login')", 'src/app/(own)/me/page.tsx': '', 'src/app/habits/[id]/page.tsx': 'notFound()',
  }
  assert.deepEqual((await readFixedPages(Object.keys(files), async (file) => files[file]!)).map(({ file, redirects, isMissing }) => [file, redirects, isMissing]), [
    ['src/app/(own)/me/page.tsx', true, false], ['src/app/gone/page.ts', false, true], ['src/app/old/page.tsx', true, false], ['src/app/page.tsx', false, false],
  ])
})

test('a title may have a › of its own', () => {
  const finds = (title: string, whole: string) => new RegExp(`(?:${pattern({ file: 'tests/acceptance/R1.spec.ts', title })})$`).test(whole)
  // The groups and the title as Playwright puts them together.
  assert.ok(finds('R1.1: Shop › Bread (new) is there', '390 px acceptance/R1.spec.ts R1.1: Shop › Bread (new) is there'))
  assert.ok(finds('the list › R1.1: Shop › Bread', '390 px acceptance/R1.spec.ts the list R1.1: Shop › Bread'))
  assert.ok(!finds('R1.1: Shop › Bread', '390 px acceptance/R1.spec.ts R1.1: Shop › Bread and more'))
})

test('accessibility names the page and each problem once', () => {
  const files = ['src/app/page.tsx', 'src/app/habits/[id]/page.tsx']
  const tests = [
    ...both({ seen: { path: '/habits/1', main: null, accessibility: ['No text (button-name): <button>'] } }).tests,
    browserTest({ file: 'tests/pages.spec.ts', title: 'src/app/page.tsx', seen: { path: '/', main: null, accessibility: ['Low contrast (color-contrast): <p>'] } }),
  ]
  assert.deepEqual(judgeAccessibility({ status: 'passed', errors: [], tests }, files), [
    'src/app/habits/[id]/page.tsx:1 [390 px, 1280 px] after "R1.1: a habit stays": No text (button-name): <button>', 'src/app/page.tsx:1 [390 px] Low contrast (color-contrast): <p>',
  ])
})

test('an address leads to the file of its page', () => {
  const files = ['src/app/page.tsx', 'src/app/habits/new/page.tsx', 'src/app/habits/[id]/page.tsx', 'src/app/(shop)/cart/page.tsx', 'src/app/docs/[...path]/page.tsx', 'src/app/habits/list.tsx']
  for (const [path, file] of [['/', files[0]], ['/habits/new', files[1]], ['/habits/12', files[2]], ['/cart', files[3]], ['/docs/a/b', files[4]], ['/habits', undefined], ['/habits/1/2', undefined]] as const) assert.equal(pageFor(path, files), file, path)
})

test('new tests have to run, and fail because something is missing', () => {
  const run = (...tests: Partial<BrowserTest>[]) => ({ result: { status: 'failed', errors: [], tests: tests.map((each) => browserTest(each)) }, timedOut: false, output: '' })
  const missing = { status: 'failed', failures: [{ line: 5, text: 'expect(locator).toBeVisible() failed' }] }
  const wide = { project: '1280 px' }
  const why = (...given: Parameters<typeof judgeMissing>) => judgeMissing(...given).problems
  assert.deepEqual(judgeMissing(read, [run(missing)]), { problems: [], passing: [] })
  assert.deepEqual(why(read, [run({}), run({ ...wide, ...missing })]), [])
  same(why(read, [run({}), run(wide)]), [/^tests\/acceptance\/R1\.spec\.ts:3 "R1\.1: a habit stays" passes already/])
  same(why(read, [run({ status: 'failed', failures: [{ line: 5, text: "TypeError: Cannot read properties of null" }] })]), [/^tests\/acceptance\/R1\.spec\.ts:5 .*can't work: TypeError/])
  // What didn't run, or said that it should fail, shows nothing.
  for (const odd of [run(), run({}), run(missing, missing), run({ ...missing, wantsStatus: 'failed' }), run({ status: 'skipped' }), run({ status: 'interrupted' })]) assert.equal(why(read, [odd]).length, 1)
  same(why(read, [{ result: undefined, timedOut: false, output: '1 failed' }]), [/without a result/])
  same(why(read, [run({}), { result: undefined, timedOut: true, output: '' }]), [/didn't finish/])
  same(why(read, [{ result: { status: 'failed', tests: [], errors: [{ file: null, line: null, text: 'SyntaxError: x' }] }, timedOut: false, output: '' }]), [/SyntaxError: x/])
})

test('says which criteria work already, but only when nothing else is wrong with the tests', () => {
  const [one] = read
  const two = { ...one!, line: 9, title: 'R1.2: it goes away', criterion: 'R1.2' }
  const again = { ...one!, line: 15, title: 'R1.1: also at night' }
  const run = (tests: typeof read, changes: Partial<BrowserTest> = {}, project = '390 px') =>
    ({ result: { status: 'failed', errors: [], tests: tests.map(({ title }) => browserTest({ title, project, ...changes })) }, timedOut: false, output: '' })
  const failing = { status: 'failed', failures: [{ line: 5, text: 'expect(locator).toBeVisible() failed' }] }
  const join = (...runs: ReturnType<typeof run>[]) => ({ ...runs[0]!, result: { ...runs[0]!.result, tests: runs.flatMap(({ result }) => result.tests) } })
  const passing = (tests: typeof read, ...runs: ReturnType<typeof run>[]) => judgeMissing(tests, runs).passing

  assert.deepEqual(passing([one!], run([one!]), run([one!], {}, '1280 px')), ['R1.1'])
  assert.deepEqual(passing([one!, two], run([one!, two]), run([one!, two], {}, '1280 px')), ['R1.1', 'R1.2'])
  assert.deepEqual(passing([one!, two], join(run([one!]), run([two], failing)), run([one!], {}, '1280 px')), ['R1.1'], 'the other one still has to be built')
  assert.deepEqual(passing([one!, again], run([one!, again]), run([one!, again], {}, '1280 px')), ['R1.1'])
  // A test that can't work, or didn't run, is a mistake in the tests, and nobody can wave that through.
  assert.deepEqual(passing([one!, two], join(run([one!]), run([two], { status: 'failed', failures: [{ line: 5, text: 'TypeError: x' }] })), run([one!], {}, '1280 px')), [])
  assert.deepEqual(passing([one!, two], run([one!]), run([one!], {}, '1280 px')), [])
  assert.deepEqual(passing([one!], run([one!])), [])
})

test('a test has to look for something that was not there before', () => {
  const run = (changes: Partial<BrowserTest>) => ({ result: { status: 'failed', errors: [], tests: [browserTest(changes)] }, timedOut: false, output: '' })
  const failedAt = (line: number, text: string) => [run({ status: 'failed', failures: [{ line, text }] })]
  assert.deepEqual(undecided(read, failedAt(5, 'expect(locator).toBeVisible() failed')), [])
  for (const odd of [failedAt(4, 'expect(locator).not.toBeVisible() failed'), failedAt(5, 'locator.click: Timeout 1000ms exceeded.')]) assert.deepEqual(undecided(read, odd), read)

  const two = [{ ...read[0]!, positives: [5, 7] }]
  const tried = (...all: [number, boolean][]) => run({ tried: all.map(([line, passed]) => ({ line, passed })) })
  assert.deepEqual(judgeTrial(two, tried([5, true], [7, false])), [])
  assert.deepEqual(judgeTrial(two, tried([5, true], [7, true], [7, false])), [], 'in a loop, one of them was new')
  assert.deepEqual(judgeTrial(two, tried([5, true])), [], 'it never came to the other one')
  same(judgeTrial(two, tried([5, true], [6, false], [7, true])), [/^tests\/acceptance\/R1\.spec\.ts:3 "R1\.1: a habit stays" would pass without the feature working: .*\(lines 5, 7\) is there already.*Add an expectation of something new.*once R1\.1 is true, such as await expect\(page\.getByText\('…'\)\)\.toBeVisible\(\)/])
  same(judgeTrial(two, { result: undefined, timedOut: true, output: '' }), [/didn't finish/])
})
