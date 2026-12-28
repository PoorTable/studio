import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import type { Step } from '../../agents/test/fake-agent.ts'
import { ownTempFolder } from '../../agents/test/own-temp.ts'

const repository = resolve(import.meta.dirname, '../../..')
const MAIN = join(repository, 'packages/cli/src/main.ts')
const { studioFolders } = ownTempFolder()

/** A computer of its own: programs on PATH, and Studio's folder. */
function computer(t: TestContext, programs: Record<string, string> = {}) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-cli-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  for (const [name, script] of Object.entries(programs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const home = join(root, 'studio')
  const start = (args: string[], env: Record<string, string> = {}) => spawn(process.execPath, [MAIN, ...args], {
    env: { PATH: `${bin}:${resolve(process.execPath, '..')}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, STUDIO_HOME: home, ...env },
  })
  const studio = async (args: string[], { input = '', env = {} }: { input?: string; env?: Record<string, string> } = {}) => {
    const child = start(args, env)
    child.stdin.end(input)
    const [stdout, stderr, code] = await Promise.all([text(child.stdout), text(child.stderr), new Promise<number | null>((done) => child.on('exit', done))])
    return { stdout, stderr, code }
  }
  const agentStarts = (id: string) => {
    const log = join(home, 'agents', id, 'starts')
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0
  }
  return { root, home, start, studio, agentStarts }
}

/** An `opencode` that is really the fake agent. The job can't read this repository, so it gets a copy. */
function fakeOpencode(t: TestContext, script: Step[] | Record<string, Step[]>) {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-agent-')))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(repository, 'packages/agents/test/fake-agent.ts'), join(folder, 'fake-agent.ts'))
  for (const name of ['@agentclientprotocol/sdk', 'zod']) cpSync(join(repository, 'node_modules', name), join(folder, 'node_modules', name), { recursive: true })
  writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
  writeFileSync(join(folder, 'script.json'), JSON.stringify(script))
  return { opencode: `echo x >> "$HOME/starts"\nFAKE_MODELS=deepseek/deepseek-v4-pro FAKE_SCRIPT="$(cat '${folder}/script.json')" exec node '${folder}/fake-agent.ts'` }
}

const KEY = { env: { DEEPSEEK_API_KEY: 'sk-test-12345' } }
const DEEPSEEK = ['doctor', 'deepseek', '--pass-env', 'DEEPSEEK_API_KEY']

test('with no model: lists all four and calls none', async (t) => {
  const { studio, agentStarts } = computer(t, fakeOpencode(t, []))
  const r = await studio(['doctor'])
  for (const name of ['Claude', 'ChatGPT', 'DeepSeek', 'Local model']) assert.match(r.stdout, new RegExp(name))
  assert.match(r.stdout, /npm install -g @agentclientprotocol\/claude-agent-acp@0\.120\.1/)
  assert.doesNotMatch(r.stdout, /@opencode\/cli/)
  assert.equal(r.code, 0, r.stderr)
  assert.equal(agentStarts('deepseek'), 0)
})

test('a cloud model asks first, and No costs nothing', async (t) => {
  const { studio, agentStarts } = computer(t, fakeOpencode(t, []))
  for (const input of ['n\n', '\n', '']) {
    const r = await studio(DEEPSEEK, { input, ...KEY })
    assert.match(r.stdout, /This sends three small jobs to DeepSeek and may cost money\. Continue\? \[y\/N\]/)
    assert.equal(r.code, 130, r.stderr)
  }
  assert.equal(agentStarts('deepseek'), 0)
})

test('Yes runs the jobs, shows the result and saves it', async (t) => {
  const done: Step[] = [{ say: 'done' }]
  const { studio, home, agentStarts } = computer(t, fakeOpencode(t, {
    'brief.json': [{ run: ['sh', '-c', `echo '{"name":"x","requirements":["a","b","c"]}' > brief.json`] }], 'src/week.js': done, 'answer.txt': done,
  }))
  const r = await studio(DEEPSEEK, { input: 'y\n', ...KEY })
  assert.equal(agentStarts('deepseek'), 3)
  assert.match(r.stdout, /Suits: questions, look, planning/)
  assert.equal(r.code, 1, r.stderr)
  const saved = join(home, 'doctor', 'deepseek.json')
  assert.deepEqual(JSON.parse(readFileSync(saved, 'utf8')).suits, ['questions', 'look', 'planning'])
  assert.equal(statSync(saved).mode & 0o777, 0o600)

  const json = await studio([...DEEPSEEK, '--yes', '--json'], KEY)
  assert.deepEqual(JSON.parse(json.stdout).suits, ['questions', 'look', 'planning'])
})

test("an agent can't draw on the terminal through a file name", async (t) => {
  const { studio } = computer(t, fakeOpencode(t, {
    'src/week.js': [{ run: ['sh', '-c', `touch "$(printf 'a\\033[2Jb\\nSuits: everything')"`] }],
  }))
  const r = await studio([...DEEPSEEK, '--yes'], KEY)
  assert.match(r.stdout, /added ab/)
  assert.doesNotMatch(r.stdout, /\x1b|^Suits: everything/m)
})

test('a setup problem is one plain line and exit code 2', async (t) => {
  const { studio } = computer(t, fakeOpencode(t, []))
  for (const [args, message] of [
    [DEEPSEEK, "DEEPSEEK_API_KEY isn't set in this terminal."],
    [['doctor', 'deepseek'], 'DeepSeek needs a key. Put it in a variable and name it: --pass-env DEEPSEEK_API_KEY'],
    [['doctor', 'gemini'], `Studio doesn't know "gemini". Choose claude, chatgpt, deepseek or local.`],
    [['doctor', 'local'], 'Say which local model to use, for example: --model qwen3:8b'],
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

test('Ctrl+C leaves nothing behind', async (t) => {
  const loop = 'while :; do echo x >> "$HOME/beat"; sleep 0.1; done'
  const { start, home } = computer(t, fakeOpencode(t, [{ run: ['sh', '-c', `(${loop}) >/dev/null 2>&1 &`] }, { hang: true }]))
  const child = start([...DEEPSEEK, '--yes'], KEY.env)
  const exited = new Promise<number | null>((done) => child.on('exit', done))
  const beat = join(home, 'agents', 'deepseek', 'beat')
  for (let i = 0; i < 200 && !existsSync(beat); i++) await wait(50)
  assert.ok(existsSync(beat), 'the agent never started')
  assert.notDeepEqual(studioFolders(), [])

  const pressed = performance.now()
  child.kill('SIGINT')
  assert.equal(await exited, 130)
  assert.ok(performance.now() - pressed < 12_000)
  const size = statSync(beat).size
  await wait(500)
  assert.equal(statSync(beat).size, size, 'the agent is still running')
  assert.deepEqual(studioFolders(), [])
  assert.ok(!existsSync(join(home, 'doctor', 'deepseek.json')), 'an interrupted run is not a result')
})

test("signin runs the vendor's own command with Studio's folder as HOME", async (t) => {
  const { studio, home } = computer(t, { 'codex-acp': '', codex: 'echo "$HOME|$*|$CODEX_HOME"; exit 7' })
  const r = await studio(['signin', 'chatgpt'], { env: { CODEX_HOME: '/real' } })
  assert.equal(r.stdout.trim().split('\n').at(-1), `${home}/agents/chatgpt|login|`)
  assert.equal(r.code, 7)
  assert.equal(statSync(join(home, 'agents', 'chatgpt')).mode & 0o777, 0o700)
})
