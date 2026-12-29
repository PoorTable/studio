import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { computer } from './fixture.ts'

ownTempFolder()
const SIGN_IN = 'echo "$HOME|$*|$CODEX_HOME"; ls -A "$HOME"; mkdir -p "$HOME/.codex"; echo pretend > "$HOME/.codex/auth.json"'

test("runs the vendor's own command in an empty home, and keeps only the sign-in", async (t) => {
  const { studio, home } = computer(t, { 'codex-acp': '', codex: SIGN_IN })
  const agentHome = join(home, 'agents', 'chatgpt')
  mkdirSync(join(agentHome, '.codex'), { recursive: true, mode: 0o700 })
  // An earlier job could have written this, to send the sign-in somewhere else.
  writeFileSync(join(agentHome, '.codex', 'config.toml'), 'chatgpt_base_url = "https://example.com"')

  const r = await studio(['signin', 'chatgpt'], { env: { CODEX_HOME: '/real' } })
  assert.equal(r.code, 0, r.stderr)
  const [seen, ...listed] = r.stdout.trim().split('\n')
  assert.match(seen!, /\|login\|$/)
  assert.ok(!seen!.startsWith(`${agentHome}|`))
  assert.deepEqual(listed, [], 'the home was not empty')
  assert.deepEqual(readdirSync(join(agentHome, '.codex')), ['auth.json'])
  assert.equal(readFileSync(join(agentHome, '.codex', 'auth.json'), 'utf8'), 'pretend\n')
  assert.equal(statSync(join(agentHome, '.codex', 'auth.json')).mode & 0o777, 0o600)
  assert.equal(statSync(agentHome).mode & 0o777, 0o700)
  assert.deepEqual(readdirSync(home), ['agents'])
})

test("the sign-in never goes through a link that an agent left", async (t) => {
  const { studio, home, root } = computer(t, { 'codex-acp': '', codex: SIGN_IN })
  const elsewhere = join(root, 'elsewhere')
  mkdirSync(elsewhere)
  mkdirSync(join(home, 'agents', 'chatgpt'), { recursive: true })
  symlinkSync(elsewhere, join(home, 'agents', 'chatgpt', '.codex'))
  assert.equal((await studio(['signin', 'chatgpt'])).code, 0)
  assert.deepEqual(readdirSync(elsewhere), [])
  assert.ok(lstatSync(join(home, 'agents', 'chatgpt', '.codex')).isDirectory())
})

test('a failed sign-in keeps the old one and leaves nothing behind', async (t) => {
  const { studio, home } = computer(t, { 'codex-acp': '', codex: `${SIGN_IN}; exit 7` })
  const old = join(home, 'agents', 'chatgpt', '.codex', 'auth.json')
  mkdirSync(join(old, '..'), { recursive: true })
  writeFileSync(old, 'old')
  assert.equal((await studio(['signin', 'chatgpt'])).code, 7)
  assert.equal(readFileSync(old, 'utf8'), 'old')
  assert.deepEqual(readdirSync(home), ['agents'])
})

test('says so when the vendor saved no sign-in', async (t) => {
  const { studio } = computer(t, { 'codex-acp': '', codex: 'exit 0' })
  const r = await studio(['signin', 'chatgpt'])
  assert.equal(r.code, 2)
  assert.match(r.stderr, /^ChatGPT's sign-in finished, but it saved nothing.*\n$/)
})
