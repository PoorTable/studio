import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { launchFor, MODELS, studioHome } from '../src/index.ts'

const PATH = tempFolder({ after })
const program = (path: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, '')
  chmodSync(path, 0o755)
  return path
}
for (const name of ['claude-agent-acp', 'codex-acp', 'codex', 'opencode']) program(join(PATH, name))
const ready = { passEnv: [], env: { PATH } }

test("each model has its own home, never the user's", () => {
  assert.equal(launchFor('claude', ready).agentHome, join(studioHome(), 'agents', 'claude'))
  assert.equal(launchFor('deepseek', ready).agentHome, join(studioHome(), 'agents', 'deepseek'))
})

test('local models get no internet at all, and their server only through a gate', () => {
  const local = (localModel: string) => {
    const { hosts, agentModel, localModel: { env, ...server } = assert.fail() } = launchFor('local', { ...ready, localModel })
    return { hosts, agentModel, server, settings: JSON.parse(env('http://127.0.0.1:5').OPENCODE_CONFIG_CONTENT!) }
  }
  assert.deepEqual(local('qwen3:8b'), {
    hosts: [], agentModel: 'ollama/qwen3:8b', server: { kind: 'ollama', port: 11434, model: 'qwen3:8b' },
    settings: { provider: { ollama: { options: { baseURL: 'http://127.0.0.1:5/v1' } } } },
  })
  assert.deepEqual(local('lmstudio/google/gemma'), {
    hosts: [], agentModel: 'lmstudio/google/gemma', server: { kind: 'lmstudio', port: 1234, model: 'google/gemma' },
    settings: { provider: { lmstudio: { options: { baseURL: 'http://127.0.0.1:5/v1' } } } },
  })
})

test('only OpenCode may run servers of its own, because it needs one to start', () => {
  const may = (Object.keys(MODELS) as (keyof typeof MODELS)[]).filter((id) => launchFor(id, { ...ready, localModel: 'x' }).ownServers)
  assert.deepEqual(may, ['deepseek', 'local'])
})

test("Claude's program is told where its temporary files go, because on macOS it doesn't look at TMPDIR", () => {
  assert.equal(launchFor('claude', ready).tempVariable, 'CLAUDE_CODE_TMPDIR')
})

test('cloud models reach their own provider and nothing else', () => {
  const reach = (id: 'claude' | 'chatgpt' | 'deepseek') => {
    const { hosts, localModel, agentModel } = launchFor(id, ready)
    return { hosts, localModel, agentModel }
  }
  assert.deepEqual(reach('claude'), { hosts: ['api.anthropic.com:443'], localModel: undefined, agentModel: undefined })
  assert.deepEqual(reach('chatgpt'), { hosts: ['chatgpt.com:443', 'auth.openai.com:443', 'api.openai.com:443'], localModel: undefined, agentModel: undefined })
  assert.deepEqual(reach('deepseek'), { hosts: ['api.deepseek.com:443'], localModel: undefined, agentModel: 'deepseek/deepseek-v4-pro' })
})

test('Codex is told that Studio does the confining', () => {
  const settings = { CODEX_ACP_EXTERNAL_SANDBOX: 'true', INITIAL_AGENT_MODE: 'external-sandbox', NO_BROWSER: '1' }
  assert.deepEqual(launchFor('chatgpt', ready).env, settings)
  for (const name of ['OPENAI_API_KEY', 'CODEX_API_KEY']) {
    assert.deepEqual(launchFor('chatgpt', { passEnv: [name], env: { PATH, [name]: 'k1' } }).env,
      { ...settings, [name]: 'k1', DEFAULT_AUTH_REQUEST: '{"methodId":"api-key"}' })
  }
})

test('passes the named variable and no other key', () => {
  const l = launchFor('deepseek', { passEnv: ['DEEPSEEK_API_KEY'], env: { PATH, DEEPSEEK_API_KEY: 'k1', OPENAI_API_KEY: 'k2' } })
  assert.equal(l.env.DEEPSEEK_API_KEY, 'k1')
  assert.ok(!('OPENAI_API_KEY' in l.env))
  assert.deepEqual(l.secrets, ['k1'])
})

test('a named variable that is missing or empty stops here', () => {
  for (const env of [{ PATH }, { PATH, DEEPSEEK_API_KEY: '' }]) {
    assert.throws(() => launchFor('deepseek', { passEnv: ['DEEPSEEK_API_KEY'], env }),
      { name: 'SetupError', message: "DEEPSEEK_API_KEY isn't set in this terminal." })
  }
})

test("something that isn't a variable's name is not repeated, because it may be the key", () => {
  assert.throws(() => launchFor('deepseek', { passEnv: ['sk-12345678'], env: { PATH } }),
    { name: 'SetupError', message: '--pass-env takes the name of a variable, such as DEEPSEEK_API_KEY, not the key itself.' })
})

test('a missing agent names the exact install command, also when the key is missing too', (t) => {
  setEnv(t, { STUDIO_HOME: '/nowhere' }) // The computer that runs this may have Studio with its programs.
  assert.throws(() => launchFor('claude', { passEnv: ['ANTHROPIC_API_KEY'], env: { PATH: '/nowhere' } }), /needs a program that isn't installed/)
  assert.throws(() => launchFor('claude', { passEnv: [], env: { PATH: '/nowhere' } }),
    /npm install -g @agentclientprotocol\/claude-agent-acp@0\.120\.1/)
})

test('local needs a model name', () => {
  assert.throws(() => launchFor('local', ready), /--model/)
})

test('runs the real program behind a link, and can read its packages', () => {
  const real = program(join(PATH, 'lib', 'node_modules', '@opencode', 'cli', 'node_modules', 'x', 'opencode.js'))
  const bin = join(PATH, 'bin')
  mkdirSync(bin)
  symlinkSync(real, join(bin, 'opencode'))
  const { command, readable } = launchFor('deepseek', { passEnv: [], env: { PATH: bin } })
  assert.deepEqual(command, [real, 'acp'])
  assert.ok(readable.includes(join(PATH, 'lib', 'node_modules')), readable.join())
})

test('never opens the whole home folder', () => {
  for (const id of Object.keys(MODELS) as (keyof typeof MODELS)[]) {
    for (const path of launchFor(id, { ...ready, localModel: 'x' }).readable) {
      assert.ok(!`${homedir()}/`.startsWith(`${path}/`), path)
    }
  }
})
