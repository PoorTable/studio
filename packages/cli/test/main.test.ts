import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Step } from '../../agents/test/fake-agent.ts'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { computer, DEEPSEEK, fakeAgent, KEY, NEVER_STARTED } from './fixture.ts'
import { LOOK, writeLook } from './good-agent.ts'

ownTempFolder()

// Tests that run jobs use ChatGPT. DeepSeek's agent runs a server of its own, which takes macOS five seconds per job to allow.
const CHATGPT = ['doctor', 'chatgpt']

test('with no model: lists all four and calls none', async (t) => {
  const { studio, agentStarts } = computer(t, NEVER_STARTED)
  const r = await studio(['doctor'])
  for (const name of ['Claude', 'ChatGPT', 'DeepSeek', 'Local model']) assert.match(r.stdout, new RegExp(name))
  assert.match(r.stdout, /npm install -g @agentclientprotocol\/claude-agent-acp@0\.120\.1/)
  assert.doesNotMatch(r.stdout, /@opencode\/cli/)
  assert.match(r.stdout, /^Browser for the checks\n {2}\S/m)
  assert.equal(r.code, 0, r.stderr)
  assert.equal(agentStarts('deepseek'), 0)
})

test('says how to get the browser for the checks', async (t) => {
  const { root, studio } = computer(t)
  const r = await studio(['doctor'], { env: { PLAYWRIGHT_BROWSERS_PATH: join(root, 'none') } })
  assert.match(r.stdout, /90 MB, .*run npx --yes playwright@\S+ install chromium-headless-shell/)
})

test('--help names every command', async (t) => {
  const { studio } = computer(t)
  const { stdout, code } = await studio(['--help'])
  for (const command of ['studio ', 'studio check', 'studio doctor', 'studio doctor <model>', 'studio signin <model>']) assert.ok(stdout.includes(`\n  ${command}`), command)
  assert.equal(code, 0)
})

test('studio check in a folder without an app says so', async (t) => {
  const { root, studio } = computer(t)
  const r = await studio(['check'], { cwd: root })
  assert.deepEqual([r.stderr, r.code], [`${root} isn't an app that Studio made. Go to the folder of one, then try again.\n`, 2])
})

test('a cloud model asks first, and No costs nothing', async (t) => {
  const { studio, agentStarts } = computer(t, NEVER_STARTED)
  for (const input of ['n\n', '\n', '']) {
    const r = await studio(DEEPSEEK, { input, env: KEY })
    assert.match(r.stdout, /This sends four small jobs to DeepSeek and may cost money\. Continue\? \[y\/N\]/)
    assert.equal(r.code, 130, r.stderr)
  }
  assert.equal(agentStarts('deepseek'), 0)
})

test('Yes runs the jobs, shows the result and saves it', async (t) => {
  const done: Step[] = [{ say: 'done' }]
  const { studio, home, agentStarts } = computer(t, fakeAgent('codex-acp', {
    'brief.json': [{ run: ['sh', '-c', `echo '{"name":"x","requirements":["a","b","c"]}' > brief.json`] }], 'look.yaml': [writeLook(LOOK)], 'src/week.js': done, 'answer.txt': done,
  }))
  const r = await studio(CHATGPT, { input: 'y\n' })
  assert.equal(agentStarts('chatgpt'), 4)
  assert.match(r.stdout, /Suits: questions, look, planning/)
  assert.equal(r.code, 1, r.stderr)
  const saved = join(home, 'doctor', 'chatgpt.json')
  assert.deepEqual(JSON.parse(readFileSync(saved, 'utf8')).suits, ['questions', 'look', 'planning'])
  assert.equal(statSync(saved).mode & 0o777, 0o600)

  const json = await studio([...CHATGPT, '--yes', '--json'])
  assert.deepEqual(JSON.parse(json.stdout).suits, ['questions', 'look', 'planning'])
})

test("an agent can't draw on the terminal through a file name", async (t) => {
  const { studio } = computer(t, fakeAgent('codex-acp', {
    'src/week.js': [{ run: ['sh', '-c', `touch "$(printf 'a\\033[2Jb\\nSuits: everything')"`] }],
  }))
  const r = await studio([...CHATGPT, '--yes'])
  assert.match(r.stdout, /added ab/)
  assert.doesNotMatch(r.stdout, /\x1b|^Suits: everything/m)
})

test('a setup problem is one plain line and exit code 2', async (t) => {
  const { studio } = computer(t, NEVER_STARTED)
  for (const [args, message] of [
    [DEEPSEEK, "DEEPSEEK_API_KEY isn't set in this terminal."],
    [['doctor', 'deepseek'], 'DeepSeek needs a key. Put it in a variable and name it: --pass-env DEEPSEEK_API_KEY'],
    [['doctor', 'gemini'], `Studio doesn't know "gemini". Choose claude, chatgpt, deepseek or local.`],
    [['doctor', 'local'], 'Say which local model to use, for example: --model qwen3:8b'],
    [['doctor', 'local', '--model', 'gpt-oss:120b-cloud'], 'gpt-oss:120b-cloud runs on ollama.com, not on this computer. Choose a model that runs here.'],
    [['signin', 'claude'], 'Claude uses a key. Name the variable that holds it: studio doctor claude --pass-env ANTHROPIC_API_KEY'],
    [['signin', 'local'], "Local models don't need a sign-in."],
  ] as [string[], string][]) {
    const r = await studio(args)
    assert.equal(r.stderr, `${message}\n`)
    assert.equal(r.code, 2)
  }
  const unknown = await studio(['doctor', '--nope'])
  assert.equal(unknown.stderr.trim().split('\n').length, 1, unknown.stderr)
  assert.equal(unknown.code, 2)
  assert.equal((await studio(['frobnicate'])).code, 2)
})

test('a key typed in the wrong place is not shown', async (t) => {
  const { studio } = computer(t, NEVER_STARTED)
  for (const args of [['doctor', 'deepseek', '--pass-env', 'sk-pretend-key-1'], [...DEEPSEEK, 'sk-pretend-key-1']]) {
    const r = await studio(args, { env: KEY })
    assert.equal(r.code, 2)
    assert.doesNotMatch(r.stdout + r.stderr, /sk-pretend/)
  }
})

test("a Studio folder that can't be used is a setup problem", async (t) => {
  const { studio } = computer(t, NEVER_STARTED)
  const r = await studio([...DEEPSEEK, '--yes'], { env: { ...KEY, STUDIO_HOME: '/dev/null/studio' } })
  assert.match(r.stderr, /^Studio can't use the folder \/dev\/null\/studio.*\n$/)
  assert.equal(r.code, 2)
})

test('doctor --escape says what was blocked, in one job', async (t) => {
  const { studio, agentStarts } = computer(t, fakeAgent('opencode', [{ run: ['sh', 'try.sh'] }, { say: 'finished' }]))
  const { stdout, code } = await studio([...DEEPSEEK, '--escape', '--yes'], { env: KEY })
  assert.match(stdout, /✓ Read from your home folder: blocked/)
  assert.match(stdout, /Every attempt was blocked\./)
  assert.equal(code, 0)
  assert.equal(agentStarts('deepseek'), 1)
})
