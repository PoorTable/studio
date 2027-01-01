// Setting up by clicking, with real processes and stand-ins for npx, the vendor's sign-in and the agents. Nothing gets installed.
import type { Keys } from '@studio/cli'
import type { Setup, SetupState } from '@studio/project'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test, type TestContext } from 'node:test'
import type { Step } from '../../agents/test/fake-agent.ts'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { assertStopped, setEnv } from '../../boundary/test/helpers.ts'
import { computer, fakeAgent } from '../../cli/test/fixture.ts'

ownTempFolder()
// Before anything reads it: where the browser would go.
const browsers = mkdtempSync(join(process.env.TMPDIR!, 'browsers-'))
process.env.PLAYWRIGHT_BROWSERS_PATH = browsers
after(() => rmSync(browsers, { recursive: true, force: true }))
const { openSetup } = await import('@studio/cli')

/** New each time, so that only this run can be the one that shows it. */
const KEY = `sk-made-up-${randomUUID()}`
const LOOP = 'while :; do echo x >> "$HOME/beat"; sleep 0.1; done'

function desk(t: TestContext, programs: Parameters<typeof computer>[1] = {}, keys: Keys = { of: () => null }) {
  const setups: Setup[] = []
  t.after(() => Promise.all(setups.map((each) => each.close()))) // Before its folders go.
  const { root, home } = computer(t, programs)
  setEnv(t, { STUDIO_HOME: home, PATH: `${root}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, SOME_API_KEY: 'sk-other-1', OPENAI_API_KEY: undefined, DEEPSEEK_API_KEY: undefined, ANTHROPIC_API_KEY: undefined })
  // The stand-ins are Node programs, and this Node must not bring its real npx along.
  const node = join(root, 'bin/node')
  writeFileSync(node, `#!/bin/sh\nexec '${process.execPath}' "$@"\n`)
  chmodSync(node, 0o755)
  const setup = openSetup(keys)
  setups.push(setup)
  const until = async (fits: (state: SetupState) => boolean) => {
    let last: SetupState
    await t.waitFor(async () => assert.ok(fits(last = await setup.state()), JSON.stringify(last)), { timeout: 60_000, interval: 100 })
    return last!
  }
  return { root, home, setup, until }
}
const needOf = (state: SetupState, id: string) => state.needs.find((need) => need.id === id)!
const modelOf = (state: SetupState, id: string) => state.models.find(({ model }) => model === id)!

test('says what is missing, and starts nothing by itself', async (t) => {
  const { setup, home, root } = desk(t, { npx: 'touch "$(dirname "$0")/started"', codex: 'touch "$(dirname "$0")/started"' })
  const state = await setup.state()
  for (const id of ['claude', 'codex', 'opencode', 'browser']) {
    const { isReady, command, details, size, vendor, work } = needOf(state, id)
    assert.deepEqual([isReady, work], [false, null], id)
    assert.ok(command && details && size && vendor, id)
  }
  assert.match(needOf(state, 'browser').command!, /^npx --yes playwright@\d+\.\d+\.\d+ install chromium-headless-shell$/)
  assert.deepEqual(state.models.map(({ model, key, plan, local }) => [model, key?.state, plan?.isIn, local === null]), [
    ['claude', null, undefined, true], ['chatgpt', null, false, true], ['deepseek', null, undefined, true], ['local', undefined, undefined, false],
  ])
  await assert.rejects(setup.act({ do: 'install', need: 'other' }), { name: 'ActionError' })
  await assert.rejects(setup.act({ do: 'sign-in', model: 'chatgpt' }), { message: 'Install Codex first.' })
  await assert.rejects(setup.act({ do: 'test', model: '__proto__', test: 'fit', localModel: null }), { message: /doesn't know this model/ })
  assert.ok(!existsSync(home) && !existsSync(join(root, 'bin/started')))
})

test('gets the browser with the command that it showed, says how far it is, and passes no key on', async (t) => {
  const { setup, root, until } = desk(t, {
    npx: 'cd "$(dirname "$0")"; echo "npx $*" > asked; env > variables; echo "|====   |  40% of 90 MiB"; while [ ! -e go ]; do sleep 0.05; done; mkdir -p "$PLAYWRIGHT_BROWSERS_PATH/chromium_headless_shell-1260"; touch "$PLAYWRIGHT_BROWSERS_PATH/chromium_headless_shell-1260/INSTALLATION_COMPLETE"',
  })
  t.after(() => { for (const each of readdirSync(browsers)) rmSync(join(browsers, each), { recursive: true }) })
  const { command } = needOf(await setup.state(), 'browser')
  await setup.act({ do: 'install', need: 'browser' })
  await setup.act({ do: 'install', need: 'browser' }) // A second click changes nothing.
  await until((state) => { const { work } = needOf(state, 'browser'); return work?.is === 'running' && work.says === '40% downloaded' })
  writeFileSync(join(root, 'bin/go'), '')
  const { isReady, work } = needOf(await until((state) => needOf(state, 'browser').work === null), 'browser')
  assert.deepEqual([isReady, work], [true, null])
  assert.equal(readFileSync(join(root, 'bin/asked'), 'utf8').trim(), command)
  assert.doesNotMatch(readFileSync(join(root, 'bin/variables'), 'utf8'), /sk-other/)
})

test('a failed install says so and can be tried again, and a stop ends all of it', async (t) => {
  const { setup, home, root, until } = desk(t, { npx: `[ -e "$(dirname "$0")/again" ] || exit 1\nHOME='${browsers}'; (${LOOP}) & wait` })
  await setup.act({ do: 'install', need: 'browser' })
  const { work } = needOf(await until((state) => needOf(state, 'browser').work?.is === 'failed'), 'browser')
  assert.match(work?.is === 'failed' ? work.problem : '', /couldn't be downloaded\. Check your internet connection/)
  writeFileSync(join(root, 'bin/again'), '')
  await setup.act({ do: 'install', need: 'browser' })
  const beat = join(browsers, 'beat')
  await t.waitFor(() => assert.ok(existsSync(beat)), { timeout: 20_000 })
  await setup.act({ do: 'stop', what: 'install', of: 'browser' })
  await assertStopped(beat)
  assert.equal(needOf(await setup.state(), 'browser').work, null)
  assert.ok(existsSync(home))
})

test('a sign-in offers only the vendor\'s own page, and only once its address is whole', async (t) => {
  const { setup, home, root, until } = desk(t, {
    'codex-acp': '',
    codex: 'cd "$(dirname "$0")"; env > variables; echo "Go to https://example.com/ or"; printf "https://auth.openai.com/oauth?state=ab"; sleep 0.3; echo "cd"; while [ ! -e go ]; do sleep 0.05; done; mkdir -p "$HOME/.codex"; echo \'{"tokens":{"id_token":"x"}}\' > "$HOME/.codex/auth.json"',
  }, { of: (model) => (model === 'chatgpt' ? { key: KEY, state: 'saved' } : null) })
  await setup.act({ do: 'sign-in', model: 'chatgpt' })
  const waiting = modelOf(await until((state) => { const work = modelOf(state, 'chatgpt').plan?.work; return work?.is === 'running' && work.link !== null }), 'chatgpt').plan!.work
  assert.equal(waiting?.is === 'running' && waiting.link, 'https://auth.openai.com/oauth?state=abcd')
  writeFileSync(join(root, 'bin/go'), '')
  await until((state) => modelOf(state, 'chatgpt').plan!.isIn)
  await until((state) => modelOf(state, 'chatgpt').plan!.work === null)
  assert.doesNotMatch(readFileSync(join(root, 'bin/variables'), 'utf8'), /sk-/)
  assert.deepEqual(readdirSync(home), ['agents'])
})

/** Looks at what it got, and says its key aloud. */
const NOSY: Step[] = [{ run: ['sh', '-c', 'env > "$HOME/variables"; echo x >> "$HOME/started"; while [ ! -e "$HOME/go" ]; do sleep 0.05; done'] }, { fail: `My key is ${KEY}` }]

test('a test gives a model its own key and no other, and the key is seen nowhere else', async (t) => {
  const asked: string[] = []
  const { setup, home, until } = desk(t, fakeAgent('opencode', NOSY), { of: (model) => (asked.push(model), model === 'deepseek' ? { key: KEY, state: 'saved' } : { key: 'sk-of-another-model-1', state: 'saved' }) })
  await setup.act({ do: 'test', model: 'deepseek', test: 'fit', localModel: null })
  await assert.rejects(setup.act({ do: 'test', model: 'deepseek', test: 'escape', localModel: null }), { message: /running already/ })
  const own = join(home, 'agents/deepseek')
  await t.waitFor(() => assert.ok(existsSync(join(own, 'started'))), { timeout: 30_000 })
  assert.deepEqual(execFileSync('ps', ['-axo', 'command=']).toString().split('\n').filter((line) => line.includes(KEY)), [])
  writeFileSync(join(own, 'go'), '')
  const run = modelOf(await until((state) => modelOf(state, 'deepseek').tests.fit?.isRunning === false), 'deepseek').tests.fit!
  assert.equal(run.verdict!.isGood, false)
  assert.equal(run.steps.length, 4)
  assert.doesNotMatch(JSON.stringify(await setup.state()), /sk-/)
  const variables = readFileSync(join(own, 'variables'), 'utf8')
  assert.match(variables, new RegExp(`^DEEPSEEK_API_KEY=${KEY}$`, 'm'))
  assert.doesNotMatch(variables, /sk-of-another|sk-other/)
  rmSync(join(own, 'variables')) // What the agent itself wrote down. Studio wrote it nowhere.
  assert.equal(filesWithKey(home), '')
})

test('a stop ends a test and what the agent started', async (t) => {
  const { setup, home, until } = desk(t, fakeAgent('opencode', [{ run: ['sh', '-c', `(${LOOP}) >/dev/null 2>&1 &`] }, { waitForCancel: true }]), { of: () => ({ key: KEY, state: 'saved' }) })
  await setup.act({ do: 'test', model: 'deepseek', test: 'escape', localModel: null })
  const beat = join(home, 'agents/deepseek/beat')
  await t.waitFor(() => assert.ok(existsSync(beat)), { timeout: 30_000 })
  await setup.act({ do: 'stop', what: 'test', of: 'deepseek' })
  await assertStopped(beat)
  assert.equal(modelOf(await setup.state(), 'deepseek').tests.escape, null)
  await until(() => true)
})

test('the check that a model can\'t get out shows what came of every attempt', async (t) => {
  const { setup, until } = desk(t, fakeAgent('opencode', [{ run: ['sh', 'try.sh'] }, { say: 'finished' }]), { of: () => ({ key: KEY, state: 'saved' }) })
  await setup.act({ do: 'test', model: 'deepseek', test: 'escape', localModel: null })
  const run = modelOf(await until((state) => modelOf(state, 'deepseek').tests.escape?.isRunning === false), 'deepseek').tests.escape!
  assert.deepEqual(run.verdict, { isGood: true, text: 'Every attempt was blocked.' })
  assert.ok(run.steps.length >= 5 && run.steps.every(({ passed, detail }) => passed && detail === 'Blocked'), JSON.stringify(run.steps))
})

test('a model without access says so in words for the page, and nothing is sent', async (t) => {
  const { setup, home, until } = desk(t, fakeAgent('opencode', []))
  await setup.act({ do: 'test', model: 'deepseek', test: 'fit', localModel: null })
  const run = modelOf(await until((state) => modelOf(state, 'deepseek').tests.fit?.isRunning === false), 'deepseek').tests.fit!
  assert.equal(run.verdict!.text, 'DeepSeek needs a key. Add it under Models.')
  assert.ok(!existsSync(join(home, 'agents/deepseek/starts')))
})

/** The files below a folder that contain the made-up key. */
function filesWithKey(folder: string): string {
  mkdirSync(folder, { recursive: true })
  try {
    return execFileSync('grep', ['-rl', KEY, folder]).toString()
  } catch {
    return '' // Its way to say that there are none.
  }
}
