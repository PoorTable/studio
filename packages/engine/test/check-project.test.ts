import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { CheckResult } from '@studio/project'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { checkProject } from '../src/index.ts'
import { agreeUntil, fakeBlueprint, gitIn, isDone, isWaitingFor, opened, world } from './fixture.ts'
import { settings } from './samples.ts'

/** A finished app of one part, and Studio is closed. */
async function finishedApp(t: TestContext) {
  const studio = await opened(world(t))
  const id = await studio.create('One part', settings())
  const { folder } = await agreeUntil(studio, id, isDone)
  await studio.close()
  const [home, blueprint] = [join(tempFolder(t), 'home'), fakeBlueprint()]
  const seen: CheckResult[] = []
  return { folder, home, blueprint, seen, check: () => checkProject({ folder, home, blueprint, onResult: (result) => seen.push(result) }) }
}

test('checks a project as it is now, and changes nothing in it', async (t) => {
  const { folder, home, blueprint, seen, check } = await finishedApp(t)
  const fine = await check()
  assert.deepEqual(fine.checks.map(({ check: name, outcome }) => `${name} ${outcome}`), ['code passed', 'modules passed', 'design passed', 'unit passed', 'acceptance passed', 'accessibility passed'])
  assert.deepEqual(seen, fine.checks)
  assert.deepEqual([fine.open, fine.passed], [[], true])
  assert.deepEqual([fine.unbuilt, blueprint.seen.requests[0]!.task.criteria], [[], ['R1.1']])
  assert.equal(blueprint.seen.installs, 0, 'the packages that Studio put there are the right ones')

  const before = [gitIn(folder, 'rev-parse', 'HEAD'), gitIn(folder, 'for-each-ref')]
  writeFileSync(join(folder, 'src/features/part-1/index.ts'), 'export {}\n')
  writeFileSync(join(folder, 'package-lock.json'), '{"lockfileVersion":3,"changed":true}')
  const status = gitIn(folder, 'status', '--porcelain')
  const broken = await check()
  assert.equal(broken.passed, false)
  assert.deepEqual(broken.checks.slice(-2).map(({ outcome, failures }) => [outcome, failures]), [['failed', ['R1.1: nothing there']], ['not-run', []]])
  assert.equal(blueprint.seen.installs, 1, 'other packages are installed first')
  assert.deepEqual([gitIn(folder, 'rev-parse', 'HEAD'), gitIn(folder, 'for-each-ref')], before)
  assert.equal(gitIn(folder, 'status', '--porcelain'), status)
  assert.deepEqual(readdirSync(join(home, 'check')), [])
})

test('names the criteria whose tests nobody has seen failing', async (t) => {
  const { folder, check } = await finishedApp(t)
  assert.deepEqual((await check()).neverFailed, [])
  const file = join(folder, 'studio/evidence/T1/result.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), neverFailed: ['R1.1'] }))
  const { passed, open, neverFailed } = await check()
  assert.deepEqual([passed, open, neverFailed], [true, [], ['R1.1']])
})

const RESULT = 'studio/evidence/T1/result.json'
/** What makes every test pass and still leaves something that nothing has shown. */
const OPEN: Record<string, [(folder: string) => void, RegExp]> = {
  'a criterion that changed after its test': [(folder) => replaceIn(folder, 'studio/brief.yaml', 'Part 1 works', 'Part 1 works offline'), /^R1: .*changed since it was tested/],
  'a requirement that changed after its test': [(folder) => replaceIn(folder, 'studio/brief.yaml', 'I want part 1', 'I want part 1 and more'), /^R1: Its description has changed/],
  'no results': [(folder) => rmSync(join(folder, 'studio/evidence'), { recursive: true }), /^R1: Nothing has tested it yet/],
  'a result without words': [(folder) => {
    const { words: _, ...result } = JSON.parse(readFileSync(join(folder, RESULT), 'utf8'))
    writeFileSync(join(folder, RESULT), JSON.stringify(result))
  }, /^R1: .*doesn't say what was tested/],
  'no plan': [(folder) => rmSync(join(folder, 'studio/plan.yaml')), /studio\/plan\.yaml is missing/],
  'a part of the plan that is not built': [(folder) => {
    const plan = readFileSync(join(folder, 'studio/plan.yaml'), 'utf8')
    writeFileSync(join(folder, 'studio/plan.yaml'), plan + plan.slice(plan.indexOf('  - ')).replace('T1', 'T2').replace('Build part 1', 'Build more'))
  }, /^T2: “Build more” isn't built yet/],
  'a criterion that is in no part': [(folder) => replaceIn(folder, 'studio/brief.yaml', '        test: browser\n', '        test: browser\n      - id: R1.2\n        text: It sings\n        test: browser\n'), /^R1: Nothing has tested it yet/],
}
const replaceIn = (folder: string, path: string, old: string, now: string) => {
  const text = readFileSync(join(folder, path), 'utf8')
  assert.ok(text.includes(old), `${path}: ${text}`)
  writeFileSync(join(folder, path), text.replace(old, now))
}

for (const [name, [change, expected]] of Object.entries(OPEN)) {
  test(`doesn't call a project fine with ${name}`, async (t) => {
    const { folder, check } = await finishedApp(t)
    change(folder)
    const { checks, open, passed } = await check()
    assert.equal(passed, false)
    assert.ok(checks.every(({ outcome }) => outcome === 'passed'))
    assert.ok(open.some((line) => expected.test(line)), open.join('\n'))
  })
}

test('clears what a killed check left, and nothing that is in use', async (t) => {
  const { folder, home, blueprint, check } = await finishedApp(t)
  const place = join(home, 'check')
  const { run } = blueprint.checks
  // A check that hangs, in a process of its own that gets killed.
  const script = join(home, '..', 'hang.ts')
  mkdirSync(home, { recursive: true })
  const at = (path: string) => JSON.stringify(join(import.meta.dirname, path))
  writeFileSync(script, `import { checkProject } from ${at('../src/index.ts')}
import { fakeBlueprint } from ${at('fixture.ts')}
const blueprint = fakeBlueprint()
blueprint.checks.run = () => { console.log('runs'); return new Promise(() => setInterval(() => {}, 1000)) }
await checkProject({ folder: ${JSON.stringify(folder)}, home: ${JSON.stringify(home)}, blueprint })
`)
  const hanging = () => {
    const child = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'inherit'] })
    t.after(() => child.kill('SIGKILL'))
    return new Promise<typeof child>((resolve) => child.stdout.once('data', () => resolve(child)))
  }
  const folders = () => readdirSync(place, { withFileTypes: true }).filter((each) => each.isDirectory()).map(({ name }) => name)
  const first = await hanging()
  const [old] = folders()
  mkdirSync(join(place, 'from-an-older-version/copy'), { recursive: true })
  const second = await hanging()
  assert.ok(folders().includes(old!), 'still in use')
  assert.ok(!folders().includes('from-an-older-version'))
  const [other] = folders().filter((name) => name !== old)
  for (const child of [first]) await new Promise((resolve) => { child.once('exit', resolve); child.kill('SIGKILL') })
  let during: string[] = []
  blueprint.checks.run = (...given) => { during = folders(); return run(...given) }
  await check()
  assert.ok(!during.includes(old!) && during.includes(other!) && during.length === 2, during.join())
  await new Promise((resolve) => { second.once('exit', resolve); second.kill('SIGKILL') })
  await Promise.all([check(), check()])
  assert.deepEqual(readdirSync(place), [])
})

test('says when the folder holds no app', async (t) => {
  const folder = tempFolder(t)
  await assert.rejects(checkProject({ folder, home: join(folder, 'home'), blueprint: fakeBlueprint() }), /isn't an app that Studio made/)
  assert.ok(!existsSync(join(folder, 'home')))
})

test('an app stops before anything is built when this computer lacks something for the checks', async (t) => {
  const usual = fakeBlueprint()
  let lacks: string | null = 'The checks need a browser. Get it with: a command'
  const w = world(t, { blueprint: Object.assign(usual, { checks: { ...usual.checks, missing: () => lacks } }) })
  const studio = await opened(w)
  const id = await studio.create('One part', settings())
  const { waiting } = await agreeUntil(studio, id, isWaitingFor('problem'))
  assert.deepEqual(waiting, { for: 'problem', detail: "Studio can't go on: The checks need a browser. Get it with: a command" })
  assert.ok(!w.agent.calls.some(({ kind }) => ['plan', 'tests', 'build'].includes(kind)))
  lacks = null
  await studio.act(id, { do: 'continue' })
  await agreeUntil(studio, id, isDone)
})
