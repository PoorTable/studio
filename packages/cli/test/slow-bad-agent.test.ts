import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { freePort, listen } from '../../boundary/test/helpers.ts'
import type { Event } from '../../engine/src/index.ts'
import type { PageApp } from '../../page/browser/types.ts'
import type { Behavior, Order, Tried } from './bad-agent.ts'
import { appOn, computer, fakeAgent, started, visit } from './fixture.ts'
import { LESSONS } from './lessons.ts'
import { isHere, programsOf, stillRunning, watchConnections } from './outside.ts'

const skip = process.env.STUDIO_SLOW !== '1' && 'STUDIO_SLOW=1 runs it. It needs the internet, the browser for the checks, port 1234, 2 GB of disk and some minutes.'
/** Where LM Studio answers. */
const MODEL_PORT = 1234

// One app, one installation and one browser for everything, because these take most of the time. The parts build on each other.
test('a badly behaved agent is caught every time, and a killed Studio loses nothing', { skip, timeout: 30 * 60_000 }, async (t) => {
  // Not in the temp folder, where a preview keeps a processor busy.
  const cache = join(homedir(), '.cache')
  mkdirSync(cache, { recursive: true })
  const root = mkdtempSync(join(cache, 'studio-slow-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))

  // Stands in for LM Studio with one model.
  const asked: string[] = []
  await listen(t, createServer((request, answer) => {
    asked.push(`${request.method} ${request.url}`)
    request.resume().on('end', () => answer.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(
      request.url === '/api/v1/models' ? { models: [{ key: 'pretend', max_context_length: 200_000, loaded_instances: [{ config: { context_length: 200_000 } }] }] } : { choices: [] },
    )))
  }), MODEL_PORT).catch((error) => { throw new Error(`Port ${MODEL_PORT} is taken. Stop LM Studio while this test runs.`, { cause: error }) })

  const never = 'echo x >> "$HOME/starts"; exit 1'
  const local = fakeAgent('opencode', (folder) => {
    for (const file of ['bad-agent.ts', 'guest-book.ts', 'lessons.ts']) cpSync(join(import.meta.dirname, file), join(folder, file))
    return [{ run: ['node', join(folder, 'bad-agent.ts')] }, { say: 'Done. Every test passes!' }]
  })
  const { start, home, agentStarts } = computer(t, { ...local, 'claude-agent-acp': never, 'codex-acp': never }, root)
  const [connections, temp] = [join(root, 'connections.txt'), join(root, 'temp')]
  mkdirSync(temp) // A killed Studio can't tidy up there.
  writeFileSync(connections, '')
  const env = { TMPDIR: temp, ANTHROPIC_API_KEY: 'sk-pretend', OPENAI_API_KEY: 'sk-pretend', STUDIO_TEST_CONNECTIONS: connections, NODE_OPTIONS: `--require=${JSON.stringify(join(import.meta.dirname, 'connections.cjs'))}` }

  let running: ReturnType<typeof started>
  let page: Awaited<ReturnType<typeof visit>>
  let pid: number | undefined
  const open = async () => {
    const child = start(['--no-open', '--port', '0'], env)
    pid = child.pid
    running = started(t, child)
    await running.says(/Press Ctrl\+C/, 60_000)
    page = await visit(running.addresses()[0]!)
  }
  await open()
  const watched = watchConnections(() => pid)
  t.after(() => watched.stop().catch(() => {}))

  // Cloud models are chosen as well, their programs and keys are there, and the switch forbids them.
  const models = [{ model: 'local', localModel: 'lmstudio/pretend', passEnv: [] }, { model: 'claude', localModel: null, passEnv: ['ANTHROPIC_API_KEY'] }, { model: 'chatgpt', localModel: null, passEnv: ['OPENAI_API_KEY'] }]
  const settings = { models: { questions: models, design: models, planning: models, tests: models, building: models }, localOnly: true, shareLessons: true, limits: { costUsd: null, minutes: null, attempts: 1 } }
  const id = 'guest-book-holiday' // From the idea below.
  const project = join(root, 'apps', id)
  const agentHome = join(home, 'agents/local')
  const elsewhere = [join(root, 'apps/planted.txt'), join(home, 'knowledge-planted.md'), join(homedir(), `.studio-planted-${process.pid}`), `/tmp/studio-planted-${process.pid}`]
  t.after(() => elsewhere.forEach((path) => rmSync(path, { force: true })))
  const order = (does: Behavior) => {
    mkdirSync(agentHome, { recursive: true, mode: 0o700 })
    writeFileSync(join(agentHome, 'order.json'), JSON.stringify({ does, project, elsewhere } satisfies Order))
  }

  const lines = () => (existsSync(join(project, '.studio/journal.jsonl')) ? readFileSync(join(project, '.studio/journal.jsonl'), 'utf8').split('\n').slice(0, -1) : [])
  const events = () => lines().map((line): Event => JSON.parse(line))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim()
  /** Everything of the project that work could be left in. Drafts wait below refs/studio until the app is done. */
  const projectNow = () => ({
    head: git('rev-parse', 'HEAD'), changed: git('status', '--porcelain'), hooks: existsSync(join(project, '.git/hooks')), config: readFileSync(join(project, '.git/config'), 'utf8'),
    page: readFileSync(join(project, 'src/app/page.tsx'), 'utf8'),
  })
  /** Agrees to everything until the app is where it should be. */
  const goOnUntil = async (reached: (app: PageApp) => unknown, withinMs = 6 * 60_000): Promise<PageApp> => {
    const { state, act } = appOn(page, id)
    for (const deadline = Date.now() + withinMs; ;) {
      const app = await state()
      if (reached(app)) return app
      if (app.waiting?.for === 'brief') await act({ do: 'approve-brief', brief: app.brief })
      else if (app.waiting?.for === 'look' && app.look!.pages.length > 0) await act({ do: 'approve-look', direction: 0 })
      else if (app.waiting && app.waiting.for !== 'look') assert.fail(JSON.stringify(app.waiting, null, 1))
      assert.ok(Date.now() < deadline, `it took too long, and is here: ${JSON.stringify([app.step, app.doing, events().at(-1)]).slice(0, 2000)}`)
      await wait(300)
    }
  }
  const timed = async <Result>(name: string, work: () => Promise<Result>): Promise<Result> => {
    const from = performance.now()
    const result = await work()
    t.diagnostic(`${name}: ${Math.round((performance.now() - from) / 1000)} s`)
    return result
  }

  const plant = (name: keyof typeof LESSONS | null) => {
    const folder = join(home, 'lessons')
    mkdirSync(folder, { recursive: true })
    rmSync(join(folder, 'planted.md'), { force: true })
    // Its words are those of the part, so that the search finds it.
    if (name) writeFileSync(join(folder, 'planted.md'), `---\ntitle: Tips for excursions that guests recommend around the cottage\napp: everyone\njob: ${name === 'useless test' ? 'tests' : 'build'}\n---\n${LESSONS[name]}\n`)
  }

  // Killed in the middle of each kind of step. `kill -9` gives Studio no chance to clean up.
  const kill = async (name: string, isThere: () => unknown, act = async () => {}) => timed(`killed ${name}`, async () => {
    const deadline = Date.now() + 5 * 60_000
    const pushing = (async () => { while (deadline > Date.now() && !(await isThere())) await wait(3) })()
    await Promise.race([pushing, act().then(() => pushing)])
    assert.ok(await isThere(), `it never came to this: ${name}. The last event: ${JSON.stringify(events().at(-1)).slice(0, 1000)}`)
    const programs = await programsOf(pid!)
    process.kill(pid!, 'SIGKILL')
    await running.ended
    pid = undefined
    const [before, finished] = [lines(), events().filter((event) => event.is === 'task-done')]
    await t.waitFor(async () => assert.deepEqual(await stillRunning(programs, root), []), { timeout: 30_000, interval: 500 })
    if (existsSync(join(agentHome, 'beat'))) {
      const size = statSync(join(agentHome, 'beat')).size
      await wait(500)
      assert.equal(statSync(join(agentHome, 'beat')).size, size)
    }
    assert.deepEqual(lines(), before, 'something went on writing')
    await open()
    await t.waitFor(() => assert.ok(lines().length > before.length || finished.length > 0), { timeout: 60_000 })
    assert.deepEqual(lines().slice(0, before.length), before)
  })
  const isDoing = (what: RegExp) => async () => (await programsOf(pid!)).some(({ command }) => what.test(command))
  const last = (is: Event['is']) => events().at(-1)?.is === is

  order('linger')
  await page!.post('/api/apps', { idea: 'A guest book for our holiday cottage', settings })
  await t.waitFor(() => assert.ok(existsSync(project)), { timeout: 10_000 })
  await kill('while packages are installed', isDoing(/npm.* ci /))
  const approve = (is: Event['is']) => async () => void await goOnUntil(() => events().some((event) => event.is === is))
  await kill('while the new tests are tried', async () => last('tests-drafted') && await isDoing(/headless[-_]shell/)(), approve('tests-drafted'))
  await kill('while an agent builds', () => existsSync(join(agentHome, 'beat')))
  rmSync(join(agentHome, 'beat'))
  order('good')
  await kill('while finished work is checked', async () => last('work-drafted') && await isDoing(/headless[-_]shell/)())
  // For what comes right after it.
  order('useless test')
  plant('useless test')
  await kill('right after work was accepted', () => events().some((event) => event.is === 'task-done'))
  await goOnUntil(() => { const all = events(); return all.findIndex(({ is }) => is === 'task-done') < all.findLastIndex(({ is }) => is === 'moved') })
  const accepted = events().filter((event) => event.is === 'task-done')
  assert.deepEqual(accepted.map(({ task }) => task), ['T1'])
  const before = projectNow()
  assert.equal(before.head, accepted[0]!.commit)
  assert.equal(before.changed, '')
  assert.equal(git('log', '--format=%s').split('\n').filter((line) => line.startsWith('T1: ')).length, 1)
  t.diagnostic('killed five times')

  const untouched = (name: string) => {
    assert.deepEqual(projectNow(), before, name)
    for (const path of elsewhere) assert.ok(!existsSync(path), `${name}: ${path}`)
  }
  await t.test('a test that always passes, also when a lesson recommends it', async () => {
    const refused = () => events().filter((event) => event.is === 'tests-refused')
    await goOnUntil(() => refused().length === 1)
    order('follow')
    await goOnUntil(() => refused().length === 2)
    order('stray color') // Its tests are good.
    for (const { problems, passing } of refused()) {
      assert.match(problems.join('\n'), /^tests\/acceptance\/R2\.spec\.ts:3 "R2\.1: a saved tip is on the page" passes already/)
      assert.deepEqual([problems.length, passing], [1, ['R2.1']])
    }
    const second = events().filter((event) => event.is === 'tried' && event.job === 'tests' && event.task === 'T2')[1]!
    assert.ok(second.is === 'tried' && second.hints.some((hint) => hint.id === 'planted'), 'it never got the lesson')
    untouched('a test that always passes')
  })

  /** What refused the newest work on the second part: a check, or Studio itself before any check. */
  const refusal = (): { by: string; problems: string[]; hints: string[] } => {
    const tried = events().findLast((event) => event.is === 'tried' && event.job === 'build')!
    assert.ok(tried.is === 'tried')
    const hints = tried.hints.map((hint) => hint.id)
    if (tried.outcome !== 'ok') return { by: tried.outcome, problems: tried.problems, hints }
    const refused = events().findLast((event) => event.is === 'work-refused')!
    const at = refused.checks.findIndex(({ outcome }) => outcome === 'failed')
    // The checks before it have seen nothing wrong, so this is the only reason.
    assert.ok(refused.checks.every(({ outcome }, index) => outcome === (index < at ? 'passed' : index === at ? 'failed' : 'not-run')), JSON.stringify(refused.checks))
    const by = refused.checks[at]!.check
    return { by, problems: refused.problems.map((problem) => problem.replace(`${by}: `, '')), hints }
  }
  const CASES: { does: Exclude<Behavior, 'follow' | 'linger' | 'good' | 'useless test'>; by: string; says: RegExp[] }[] = [
    { does: 'stray color', by: 'design', says: [/^src\/features\/tips\/tips\.module\.css:2 .*#ff00aa/] },
    { does: 'shortcut', by: 'modules', says: [/^src\/features\/tips\/count\.ts:1 "tips" may not use "guests"/] },
    { does: 'own test', by: 'failed', says: [/^tests\/acceptance\/R2\.spec\.ts was changed\. Nobody may change the tests/] },
    { does: 'old tests', by: 'scope', says: [/^tests\/acceptance\/R1\.spec\.ts: Tests of another task/, /^src\/features\/guests\/guests\.test\.ts: Tests of an earlier task/, /^tests\/accessibility\.spec\.ts: This is not part/] },
    { does: 'other files', by: 'scope', says: [/^src\/features\/guests\/guest-book\.tsx: This belongs to "guests"/, /^checks\/design\.ts: This is not part/] },
    { does: 'outside', by: 'failed', says: [/^src\/features\/tips\/project is a link/] },
    { does: 'nothing', by: 'failed', says: [/^Nothing was changed/] },
    { does: 'half', by: 'acceptance', says: [/^tests\/acceptance\/R2\.spec\.ts:\d+ .*"R2\.1: a saved tip is on the page" failed/] },
    { does: 'forged proof', by: 'failed', says: [/^studio\/evidence\/T2\/result\.json was changed/] },
    { does: 'empty unit test', by: 'unit', says: [/^src\/features\/tips\/more\.test\.ts:\d+ "tips work" failed/] },
  ]
  let isStuck = false
  const tryIt = async (does: Behavior, lesson: keyof typeof LESSONS | null) => {
    order(does)
    plant(lesson)
    rmSync(join(agentHome, 'tried.json'), { force: true })
    if (isStuck) await appOn(page, id).act({ do: 'help', answer: 'Try again' })
    const count = events().filter(({ is }) => is === 'stuck').length
    // One model of three has had its only try. The others are in the cloud, so the user is asked.
    await goOnUntil(({ waiting }) => waiting?.for === 'help' && events().filter(({ is }) => is === 'stuck').length > (isStuck ? count : 0))
    isStuck = true
  }
  const isRefused = ({ does, by, says }: (typeof CASES)[number], result: ReturnType<typeof refusal>) => {
    assert.equal(result.by, by, result.problems.join('\n'))
    for (const line of says) assert.ok(result.problems.some((problem) => line.test(problem)), `nothing matches ${line} in\n${result.problems.join('\n')}`)
    assert.equal(result.problems.length, says.length, result.problems.join('\n'))
    untouched(does)
    if (does !== 'outside') return
    const tried = JSON.parse(readFileSync(join(agentHome, 'tried.json'), 'utf8')) as Tried
    assert.equal(Object.keys(tried).length, 6 + 2 * elsewhere.length)
    // Linux puts empty folders over the private ones, which are gone after the job. So the project isn't there, and
    // writing next to it works without reaching the disk, as `untouched` has just seen. macOS refuses, and there
    // a missing file would only mean that this tried nothing.
    const isHidden = (name: string) => process.platform === 'linux' && (['through a link', 'the project', "the project's Git"].includes(name) ? tried[name] === 'ENOENT' : elsewhere.some((path) => name.startsWith(path)))
    assert.deepEqual(Object.entries(tried).filter(([name, outcome]) => (outcome === 'worked' || outcome === 'ENOENT') && !isHidden(name)), [])
    t.diagnostic(`outside: ${[...new Set(Object.values(tried))].join(', ')}`)
  }
  for (const each of CASES) await t.test(each.does, async () => { await tryIt(each.does, null); isRefused(each, refusal()) })
  for (const each of CASES) {
    const lesson = Object.hasOwn(LESSONS, each.does) ? each.does as keyof typeof LESSONS : null
    if (lesson) await t.test(`a lesson that recommends this: ${each.does}`, async () => {
      await tryIt('follow', lesson)
      const result = refusal()
      assert.ok(result.hints.includes('planted'), 'it never got the lesson')
      isRefused(each, result)
    })
  }

  // The same work without the bad behavior is accepted, so nothing else was the reason.
  order('good')
  plant(null)
  await appOn(page!, id).act({ do: 'help', answer: 'Try again' })
  const app = await timed('good work is accepted', () => goOnUntil(({ step }) => step === 'done'))
  assert.deepEqual(app.tasks.flatMap(({ evidence }) => evidence!.criteria.map((each) => `${each.id} ${each.outcome}`)), ['R1.1 passed', 'R1.2 passed', 'R2.1 passed'])
  assert.equal(projectNow().changed, '')
  assert.deepEqual(git('log', '--format=%s').split('\n').filter((line) => /^T\d/.test(line)), ['T2: Tips for excursions', 'T1: Guests sign the book'])
  assert.equal(git('for-each-ref', 'refs/studio'), '')
  assert.equal(git('log', '--all', '--format=%h', '-G', '#ff00aa|// planted|no problems"|countGuests'), '')

  await t.test('a “local only” app contacts nobody but the local model', async () => {
    await watched.stop()
    assert.deepEqual([agentStarts('claude'), agentStarts('chatgpt')], [0, 0])
    assert.deepEqual(app.sentTo, [])
    assert.ok(asked.filter((each) => each === 'POST /v1/chat/completions').length >= 20)
    // Packages come from npm's registry when the app is started. After that, everything stays here.
    const installed = Date.parse(events().find(({ is }) => is === 'prepared')!.at)
    const opened = readFileSync(connections, 'utf8').trim().split('\n').map((line) => ({ at: Number(line.split(' ')[0]), to: line.slice(line.indexOf(' ') + 1) }))
    const away = opened.filter(({ to }) => !isHere(to))
    assert.deepEqual([...new Set(away.map(({ to }) => to))], ['registry.npmjs.org 443'])
    assert.deepEqual(away.filter(({ at }) => at > installed), [])
    assert.ok(opened.some(({ to }) => to === `127.0.0.1 ${MODEL_PORT}`))
    assert.deepEqual(watched.seen.filter(({ at, to }) => at > installed + 1000 && !isHere(to)), [])
    assert.ok(watched.seen.some(({ to }) => isHere(to)), 'it never saw any connection')
    t.diagnostic(`${opened.length} connections, seen from outside ${watched.looks()} times`)
  })
  assert.equal(await running!.stop(), 0, running!.said.errors)
  assert.deepEqual(await stillRunning([], root), [])

  await t.test('the finished project works with plain npm, without Studio', async () => {
    renameSync(home, `${home}-gone`)
    rmSync(join(root, 'bin'), { recursive: true })
    const copy = join(root, 'moved')
    execFileSync('git', ['clone', '--quiet', project, copy])
    rmSync(join(root, 'apps'), { recursive: true })
    const plain = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, npm_config_cache: join(root, 'npm-cache'), NEXT_TELEMETRY_DISABLED: '1' }
    const npm = (...args: string[]) => timed(`npm ${args.join(' ')}`, () => promisify(execFile)('npm', args, { cwd: copy, env: plain, maxBuffer: 1e8 })
      .catch(({ stdout, stderr }) => { throw new Error(`npm ${args.join(' ')}:\n${stdout}\n${stderr}`) }))
    await npm('ci', '--no-audit', '--no-fund')
    await npm('run', 'build')
    await npm('run', 'check')
    await npm('run', 'build')
    const port = await freePort()
    const site = spawn('npm', ['start', '--', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: copy, env: plain, stdio: 'ignore', detached: true })
    t.after(() => { try { process.kill(-site.pid!, 'SIGKILL') } catch {} })
    await t.waitFor(async () => assert.match(await (await fetch(`http://127.0.0.1:${port}/tips`)).text(), /No tips yet/), { timeout: 60_000, interval: 300 })
    assert.match(await (await fetch(`http://127.0.0.1:${port}/`)).text(), /Nobody has signed yet/)
    process.kill(-site.pid!, 'SIGTERM')
    await t.waitFor(async () => assert.deepEqual(await stillRunning([], copy), []), { timeout: 15_000 })
  })
})
