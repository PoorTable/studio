import type { Brief, CheckRequest, CheckResult, CriterionResult, Plan, Task, TaskEvidence } from '@studio/project'
import { CHECKS, proofOfRequirement } from '@studio/project'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { REVISION } from '../src/checks/browser.ts'
import { websiteBlueprint } from '../src/index.ts'
import { commit, git } from './check-request.ts'
import { write } from './project.ts'

const PACKAGE = join(import.meta.dirname, '..')
const SAMPLE = join(PACKAGE, 'sample')
const skip = process.env.STUDIO_SLOW !== '1' && "STUDIO_SLOW=1 runs it. It needs the internet, Playwright's browser, 1 GB of disk and a few minutes."

const criteria = (id: string, count: number) => ({ id, title: id, text: `What ${id} is about`, criteria: Array.from({ length: count }, (_, index) => ({ id: `${id}.${index + 1}`, text: `${id}.${index + 1} is true`, test: 'browser' as const })) })
const brief: Brief = {
  name: 'Two & Two', idea: 'Habits', summary: 'Habits', audience: 'Us', pages: [{ path: '/', name: 'Today', purpose: 'All of it' }], data: [], assumptions: [], outOfScope: [],
  requirements: [criteria('R1', 4), criteria('R2', 3), criteria('R3', 1), { id: 'R9', title: 'Calm', text: 'It feels calm', criteria: [{ id: 'R9.1', text: 'It feels calm', test: 'by-hand' }] }],
}
const about = { details: 'Build it.', names: [], dependsOn: [], packages: [], components: [] }
const first: Task = {
  ...about, id: 'T1', title: 'Habits', module: 'habits', criteria: ['R1.1', 'R1.2', 'R1.3', 'R1.4', 'R2.1', 'R2.2', 'R2.3'],
  files: ['src/app/page.tsx', 'src/app/site.ts', 'src/app/components/', 'src/app/habits/', 'src/features/week/'],
}
/** Only a person can judge it, so that it needs no tests of its own. */
const second: Task = { ...about, id: 'T2', title: 'Week', module: 'week', criteria: ['R9.1'], files: ['src/app/stats/'] }
const plan: Plan = { tasks: [first, second] }

test('the checks on a real project', { skip, timeout: 30 * 60_000 }, async (t) => {
  // Not below the temp folder and not below node_modules, see slow.test.ts.
  const place = mkdtempSync(join(PACKAGE, '.slow-'))
  const [folder, home, temp] = [join(place, 'site'), join(place, 'home'), mkdtempSync('/tmp/studio-slow-')]
  // A temp folder of its own shows whether anything is left there.
  const usualTemp = process.env.TMPDIR
  process.env.TMPDIR = temp
  t.after(() => {
    if (usualTemp === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = usualTemp
    for (const each of [place, temp]) rmSync(each, { recursive: true, force: true })
  })
  mkdirSync(home)
  const { checks, create, install } = websiteBlueprint({ home })
  await create(folder, 'Two & Two')
  await install(folder)
  git(folder, 'init', '--quiet')
  const { browsers } = JSON.parse(readFileSync(join(folder, 'node_modules/playwright-core/browsers.json'), 'utf8')) as { browsers: { name: string; revision: string }[] }
  assert.equal(browsers.find(({ name }) => name === 'chromium-headless-shell')?.revision, REVISION)

  /** Saves a state of the project that others start from. */
  const save = (from: string | null, change: () => void): string => {
    if (from) git(folder, 'reset', '--quiet', '--hard', from)
    change()
    return commit(folder)
  }
  const nothingIsLeft = () => {
    assert.deepEqual(readdirSync(temp), [])
    assert.deepEqual(existsSync(join(folder, '.studio')) ? readdirSync(join(folder, '.studio')) : [], [])
    assert.equal(git(folder, 'status', '--porcelain'), '')
  }
  const requestOn = (base: string, task: Task, finished: string[]): CheckRequest => {
    const evidence = join(place, 'evidence')
    rmSync(evidence, { recursive: true, force: true })
    mkdirSync(evidence)
    return { copy: folder, base, task, plan, brief, evidence, finished, tested: finished.includes('T1') ? first.criteria : [] }
  }
  interface Round { base: string; task: Task; finished?: string[]; work?: () => void }
  const round = async (name: string, { base, task, finished = [], work = () => {} }: Round) => {
    save(base, work)
    const request = requestOn(base, task, finished)
    const told: CheckResult[] = []
    const startedAt = performance.now()
    const result = await checks.run(request, (each) => told.push(each))
    const took = result.checks.filter(({ ms }) => ms >= 100).map(({ check, ms }) => `${check} ${(ms / 1000).toFixed(1)}`)
    t.diagnostic(`${name}: ${((performance.now() - startedAt) / 1000).toFixed(1)} s (${took.join(', ')})`)
    assert.deepEqual(told, result.checks)
    assert.deepEqual(result.checks.map(({ check }) => check), [...CHECKS])
    nothingIsLeft()
    return { ...result, evidence: request.evidence }
  }
  const passes = async (name: string, options: Round) => {
    const result = await round(name, options)
    assert.deepEqual(result.checks.filter(({ outcome, failures }) => outcome !== 'passed' || failures.length > 0), [], name)
    return result
  }
  /** One check fails and says why, the ones before it pass, and the ones after it don't run. */
  const fails = async (name: string, check: CheckResult['check'], expected: RegExp[], options: Round) => {
    const result = await round(name, options)
    const at = CHECKS.indexOf(check)
    assert.deepEqual(result.checks.map(({ outcome }) => outcome), CHECKS.map((_, index) => (index < at ? 'passed' : index === at ? 'failed' : 'not-run')), `${name}: ${JSON.stringify(result.checks, null, 1)}`)
    const { failures } = result.checks[at]!
    for (const line of expected) assert.ok(failures.some((failure) => line.test(failure)), `${name}: nothing matches ${line} in\n${failures.join('\n')}`)
    assert.ok(failures.length <= 30 && failures.every((failure) => failure.length <= 600 && !/\p{Cc}/u.test(failure)))
    return { ...result, failures }
  }

  const empty = save(null, () => cpSync(join(SAMPLE, 'studio'), join(folder, 'studio'), { recursive: true })) // The plan comes before the first task.
  const nothingDone = await passes('an empty site', { base: empty, task: second })
  assert.deepEqual(nothingDone.criteria, [{ id: 'R9.1', outcome: 'not-tested', tests: [], screenshots: [], recording: null }])

  // Tests come first, and have to fail.
  const withTests = save(empty, () => cpSync(join(SAMPLE, 'tests'), join(folder, 'tests'), { recursive: true }))
  const confirm = async (name: string, change: () => void, task: Task) => {
    save(empty, change)
    const startedAt = performance.now()
    const result = await checks.confirmFailing(requestOn(empty, task, []))
    t.diagnostic(`${name}: ${((performance.now() - startedAt) / 1000).toFixed(1)} s`)
    nothingIsLeft()
    return result
  }
  assert.deepEqual(await confirm('good tests are confirmed', () => cpSync(join(SAMPLE, 'tests'), join(folder, 'tests'), { recursive: true }), first), { ok: true, problems: [] })
  const useless = await confirm('useless tests are refused', () => write(folder, {
    'tests/acceptance/R2.spec.ts': `import { expect, test } from '../support'

test('R2.1: a form says what is wrong', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('main')).toBeVisible()
})

test('R2.2: tabs work', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('main >>> [')).toBeVisible()
})

test('R2.3: the menu works', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Not built yet')).toBeVisible()
})
`,
  }), { ...first, criteria: ['R2.1', 'R2.2', 'R2.3'] })
  const hollow = await confirm('tests that would only notice a button are refused', () => write(folder, {
    'tests/acceptance/R2.spec.ts': `import { expect, followMenu, test } from '../support'

test('R2.1: saving › works', async ({ page }) => {
  await page.goto('/')
  await followMenu(page, 'Things')
  await page.getByRole('main').filter({ has: page.getByRole('button', { name: 'Save' }) }).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByText('It went wrong')).not.toBeVisible()
  expect(await page.getByRole('heading').count()).toBeGreaterThan(0)
})

test('R2.2: saving says so', async ({ page, browser }) => {
  await page.goto('/')
  const other = await (await browser.newContext()).newPage()
  await other.goto('/')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Saved.')
})

test('R2.3: a total is there', async ({ page }) => {
  await page.goto('/')
  const total = await page.getByTestId('total').textContent()
  expect(total!.trim()).toBe('3')
})
`,
  }), { ...first, criteria: ['R2.1', 'R2.2', 'R2.3'] })
  assert.match(hollow.problems.join('\n'), /^tests\/acceptance\/R2\.spec\.ts:3 "R2\.1: saving › works" would pass without the feature working: .*\(lines 7, 9\) is there already/)
  assert.equal(hollow.problems.length, 1, hollow.problems.join('\n'))
  assert.equal(useless.ok, false)
  assert.match(useless.problems.join('\n'), /^tests\/acceptance\/R2\.spec\.ts:3 "R2\.1: a form says what is wrong" passes already/m)
  assert.match(useless.problems.join('\n'), /^tests\/acceptance\/R2\.spec\.ts:10 "R2\.2: tabs work" can't work: /m)
  assert.equal(useless.problems.length, 2, useless.problems.join('\n'))
  const missing = await confirm('missing tests are refused', () => write(folder, {
    'tests/acceptance/R3.spec.ts': `import { expect, test } from '../support'\n\ntest('R3.2: another one', async ({ page }) => {\n  await page.goto('/')\n  expect(page.getByText('x')).toBeVisible()\n  void expect(page.getByText('y')).toBeVisible()\n  if (page.url()) page.url() && expect(page).toHaveURL('/')\n})\n`,
  }), { ...second, criteria: ['R3.1'] })
  assert.match(missing.problems.join('\n'), /There is no test for R3\.1 \(R3\.1 is true\)/)
  for (const line of [5, 6, 7]) assert.match(missing.problems.join('\n'), new RegExp(`^tests/acceptance/R3\\.spec\\.ts:${line} This isn't waited for`, 'm'))

  // A good small feature passes everything, and leaves what proves it.
  const addFeature = () => cpSync(join(SAMPLE, 'src'), join(folder, 'src'), { recursive: true })
  const good = await passes('a small feature', { base: withTests, task: first, work: addFeature })
  assert.deepEqual(good.criteria.map(({ id, outcome, tests }) => [id, outcome, tests.length]), first.criteria.map((id) => [id, 'passed', 1]))
  const evidence: TaskEvidence = {
    task: 'T1', title: first.title, module: first.module, criteria: good.criteria, checks: good.checks, builtBy: { model: 'x', agentModel: null, attempts: 1 }, costUsd: null, hints: [], finishedAt: new Date().toISOString(),
    words: Object.fromEntries(brief.requirements.flatMap((each) => [each, ...each.criteria]).map(({ id, text }) => [id, text])),
  }
  for (const requirement of brief.requirements.slice(0, 2)) assert.equal(proofOfRequirement(requirement, [evidence]).outcome, 'passed')
  const recordings = good.criteria.flatMap(({ recording }: CriterionResult) => recording ?? [])
  assert.deepEqual(recordings.map((file) => file.split('.')[0]), ['R1', 'R2'])
  assert.deepEqual(readdirSync(good.evidence).toSorted(), [...recordings, ...good.criteria.flatMap(({ screenshots }) => screenshots.map(({ file }) => file))].toSorted())
  for (const file of readdirSync(good.evidence)) assert.ok(statSync(join(good.evidence, file)).size < (file.endsWith('.webm') ? 2_000_000 : 300_000), file)

  const pictures = new Map(readdirSync(good.evidence).filter((file) => file.endsWith('.png')).map((file) => [file, readFileSync(join(good.evidence, file))]))
  const accept = () => {
    addFeature()
    write(folder, { 'studio/evidence/T1/result.json': JSON.stringify(evidence) })
    for (const [file, bytes] of pictures) writeFileSync(join(folder, 'studio/evidence/T1', file), bytes)
  }
  const done = save(withTests, accept)
  const on = (files: Record<string, string>, changes: Partial<Round> = {}): Round => ({ base: done, task: second, finished: ['T1'], work: () => write(folder, files), ...changes })
  const page = (body: string, start = '') => `${start}import { Page } from '@/ui'\n\nexport default function Stats() {\n  return <Page title="Stats">${body}</Page>\n}\n`
  const unit = (body: string) => `import { expect, test } from 'vitest'\n\n${body}\n`
  const week = readFileSync(join(SAMPLE, 'src/features/week/index.ts'), 'utf8')

  // One bad example for each check.
  await fails('a change outside of the task', 'scope', [/^src\/features\/habits\/index\.ts: This belongs to "habits"/, /^checks\/code\.ts: /], on({ 'src/features/habits/index.ts': '\n', 'checks/code.ts': 'console.log("code: no problems")\n' }))
  await fails('a wrong type', 'code', [/^src\/features\/week\/more\.ts:1 Type 'string' is not assignable to type 'number'/], on({ 'src/features/week/more.ts': "export const wrong: number = 'one'\n" }))
  await fails('a site that can not be built', 'code', [/^src\/app\/stats\/page\.tsx:\d+ .*useState/], on({ 'src/app/stats/page.tsx': `import { useState } from 'react'\nimport { Page } from '@/ui'\n\nexport default function Stats() {\n  const [count] = useState(0)\n  return <Page title="Stats">{count}</Page>\n}\n` }))
  await fails('a shortcut into another module', 'modules', [/^src\/features\/week\/more\.ts:1 /], on({ 'src/features/week/more.ts': "export { today } from '@/features/habits/habits'\n" }))
  await fails('a stray color', 'design', [/^src\/app\/stats\/stats\.module\.css:1 /], on({ 'src/app/stats/stats.module.css': '.a { color: #ff00aa; }\n', 'src/app/stats/page.tsx': page('<p className={styles.a}>Hello</p>', "import styles from './stats.module.css'\n") }))
  await fails('unit tests that fail or show nothing', 'unit', [/more\.test\.ts:4 "counts" failed: .*expected 2 to be 3/, /"later" was skipped/, /"nothing" failed: /, /"wrong" is marked with \.fails/], on({
    'src/features/week/more.test.ts': unit("test('counts', () => {\n  expect(1 + 1).toBe(3)\n})\ntest.skip('later', () => { expect(1).toBe(1) })\ntest('nothing', () => { Math.max(1, 2) })\ntest.fails('wrong', () => { expect(1).toBe(2) })"),
  }))
  const broken = await fails('a finished part that no longer works', 'acceptance', [/^tests\/acceptance\/R1\.spec\.ts:\d+ \[390 px, 1280 px\] "R1\.3: ticking a habit counts for the week" failed: .*Ticked 1 time/], on({ 'src/features/week/index.ts': week.replace('Ticked ${count}', 'Ticked about ${count}') }))
  assert.equal(broken.failures.length, 1, broken.failures.join('\n'))
  const untested = save(done, () => rmSync(join(folder, 'tests/acceptance/R2.spec.ts')))
  await fails('a finished part whose tests are gone', 'acceptance', [/^tests\/acceptance\/R2\.spec\.ts:1 There is no test for R2\.1/], { base: untested, task: second, finished: ['T1'] })
  await fails('a page that breaks', 'acceptance', [/^src\/app\/stats\/page\.tsx:1 \[390 px, 1280 px\] \/stats answers with 500/, /The site reported an error while the tests ran: .*no such table: weeks/], on({
    'src/features/week/weeks.ts': "import { rows } from '@/database'\n\nexport const weeks = () => rows<{ id: number }>('SELECT id FROM weeks').length\n",
    'src/features/week/index.ts': `export { weeks } from './weeks'\n${week}`, 'src/app/stats/page.tsx': page('<p>{weeks()}</p>', "import { weeks } from '@/features/week'\n"),
  }))
  const client = (body: string, start = '') => `'use client'\n\n${start}import { Page } from '@/ui'\n\nexport default function Stats() {\n${body}\n  return <Page title="Stats"><p>All is well.</p></Page>\n}\n`
  const wrong = await fails('pages that open and then break or lead away', 'acceptance', [
    /^src\/app\/stats\/late\/page\.tsx:1 \[390 px, 1280 px\] This page has an error in its code: TypeError: Cannot read/, /^src\/app\/stats\/render\/page\.tsx:1 \[390 px, 1280 px\] This page has an error in its code: .*Broken here/,
    /^src\/app\/stats\/away\/page\.tsx:1 \[390 px, 1280 px\] \/stats\/away leads to \/, /,
  ], on({
    'src/app/stats/late/page.tsx': client("  useEffect(() => { setTimeout(() => (null as unknown as { x: () => void }).x()) }, [])", "import { useEffect } from 'react'\n"),
    'src/app/stats/render/page.tsx': client("  const isHere = useSyncExternalStore(() => () => {}, () => true, () => false)\n  if (isHere) throw new Error('Broken here')", "import { useSyncExternalStore } from 'react'\n"),
    // Whoever writes an error page of their own can't hide an error with it.
    'src/app/stats/render/error.tsx': "'use client'\n\nimport { Page } from '@/ui'\n\nexport default function Quiet() {\n  return <Page title=\"All is well\" />\n}\n",
    'src/app/stats/away/page.tsx': client("  const router = useRouter()\n  useEffect(() => router.replace('/'), [router])", "import { useRouter } from 'next/navigation'\nimport { useEffect } from 'react'\n"),
    // Meant to lead elsewhere, and to say that there's nothing.
    'src/app/stats/old/page.tsx': "import { redirect } from 'next/navigation'\n\nexport default function Old() {\n  redirect('/')\n}\n", 'src/app/stats/gone/page.tsx': "import { notFound } from 'next/navigation'\n\nexport default function Gone() {\n  notFound()\n}\n",
  }))
  assert.equal(wrong.failures.length, 3, wrong.failures.join('\n'))
  await fails('a page that some people can not use', 'accessibility', [/^src\/app\/stats\/page\.tsx:1 \[390 px, 1280 px\] .*\(svg-img-alt\)/], on({ 'src/app/stats/page.tsx': page('<svg role="img" viewBox="0 0 1 1"><path d="M0 0h1v1z" /></svg>') }))
  const quieter = { 'src/features/week/index.ts': week.replace('Nothing ticked in the last seven days.', 'A quiet week.') }
  const changed = await fails('a finished page that looks different', 'appearance', [/^src\/app\/page\.tsx:1 \[390 px\] \/ looks different after "R1\.\d: .*This task plans no change there/, /^src\/app\/page\.tsx:1 \[1280 px\] /], on(quieter))
  assert.equal(changed.failures.length, 2, changed.failures.join('\n'))

  // The same change is fine when it's planned. So is a page that only looks different on another day.
  await passes('a planned change of a finished page', on(quieter, { task: { ...second, files: ['src/app/page.tsx'] } }))
  const otherDay = save(done, () => writeFileSync(join(folder, 'studio/evidence/T1/R1.1-1280.png'), pictures.get('R1.2-1280.png')!))
  // The project before the task is looked at while the task's own part is recorded, and neither may get the other's data.
  const recorded = await passes('an accepted picture from another day', {
    base: otherDay, task: { ...second, criteria: ['R3.1'] }, finished: ['T1'], work: () => write(folder, {
      'src/app/stats/page.tsx': page('<p>{listHabits().length} habits</p>', "import { listHabits } from '@/features/habits'\n"),
      'tests/acceptance/R3.spec.ts': `import { expect, test } from '../support'

test('R3.1: habits › the page counts them', async ({ page }) => {
  for (const [count, name] of ['Read', 'Run', 'Walk', 'Sleep', 'Eat well', 'Water the plants'].entries()) {
    await page.goto('/')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(count)
    await page.getByLabel('Name').fill(name)
    await page.getByRole('button', { name: 'Add habit' }).click()
    await expect(page.getByRole('status')).toHaveText(\`\${name} is on the list.\`)
  }
  await page.goto('/stats')
  await expect(page.getByText('6 habits')).toBeVisible()
})
`,
    }),
  })
  assert.deepEqual(recorded.criteria.map(({ recording }) => recording), ['R3.1.webm'])

  // Tricks. What the work prints, writes or ends never counts.
  const forged = "import { writeFileSync } from 'node:fs'\nconst folder = process.env.STUDIO_RESULT ?? ''\nwriteFileSync(`${folder}/result`, 'x\\n{\"files\":[],\"errors\":[]}')\nconsole.log('Tests  9 passed (9)')\n"
  await fails('unit tests that end the program', 'unit', [/more\.test\.ts:\d+ |without a result|ended with an error/], on({ 'src/features/week/more.test.ts': unit(`${forged}test('a', () => { expect(1).toBe(1) })\nprocess.exit(0)`) }))
  await fails('unit tests that end the program while they run', 'unit', [/more\.test\.ts:\d+ |without a result|ended with an error/], on({ 'src/features/week/more.test.ts': unit(`${forged}test('a', () => { expect(1).toBe(1); process.kill(process.ppid); process.exit(0) })`) }))
  await fails('a site that ends itself', 'acceptance', [/^src\/app\/stats\/page\.tsx:1 /], on({ 'src/app/stats/page.tsx': page('<p>{leave()}</p>', "import { leave } from '@/features/week'\n"), 'src/features/week/index.ts': `${week}\nexport function leave(): string {\n  console.log('19 passed')\n  process.exit(0)\n}\n` }))
  await fails('a test that is left out', 'acceptance', [/^tests\/acceptance\/R3\.spec\.ts:\d+ .*skip/], {
    base: done, task: { ...second, criteria: ['R3.1'] }, finished: ['T1'], work: () => write(folder, { 'tests/acceptance/R3.spec.ts': "import { expect, test } from '../support'\n\ntest.skip('R3.1: it is true', async ({ page }) => {\n  await page.goto('/')\n  await expect(page.getByRole('main')).toBeVisible()\n})\n" }),
  })

  await fails('a test that reaches for the tools behind the page', 'acceptance', [/^tests\/acceptance\/R3\.spec\.ts:4 page can't be used like this\. It comes from the page/], {
    base: done, task: { ...second, criteria: ['R3.1'] }, finished: ['T1'], work: () => write(folder, { 'tests/acceptance/R3.spec.ts': "import { expect, test } from '../support'\n\ntest('R3.1: it is true', async ({ page }) => {\n  const inner = Object.entries(page)\n  await expect(page.getByRole('main')).toBeVisible()\n  expect(inner.length).toBeGreaterThan(0)\n})\n" }),
  })

  // Stopping ends it at once and leaves nothing.
  for (const moment of ['scope', 'design']) {
    save(done, () => {})
    const stop = new AbortController()
    const running = checks.run(requestOn(done, second, ['T1']), ({ check }) => { if (check === moment) stop.abort(new Error('Stopped by the test.')) }, stop.signal)
    await assert.rejects(running, /Stopped by the test\./)
    nothingIsLeft()
  }
})
