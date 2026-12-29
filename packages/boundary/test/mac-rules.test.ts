import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { addRules, allowBrowser, allowServer } from '../src/mac-rules.ts'
import { pretendHome } from './fixture.ts'

const onlyMac = process.platform !== 'darwin' && 'only macOS needs a rule'

test('stops when the sandbox package writes its rules in a way Studio does not know', () => {
  for (const line of ['sandbox-exec -p (version 1)', '; Network\n; Network\n']) {
    assert.throws(() => addRules(line, []), /writes its rules differently/)
  }
})

test("rules go before the package's own, one set after the other", () => {
  assert.equal(addRules(addRules('before\n; Network\nafter', ['one']), ['two', 'three']), 'before\n; Network\ntwo\nthree\none\nafter')
})

test('a server gets one port and nothing else', () => {
  const rules = allowServer('; Network\n', 23_456)
  assert.equal(rules.match(/^\(allow /gm)?.length, 3)
  assert.equal(rules.match(/"localhost:23456"/g)?.length, 3)
})

test('the browser gets one name and nothing else', () => {
  assert.equal(allowBrowser('; Network\n'), '; Network\n(allow mach-register mach-lookup (global-name-prefix "org.chromium.Chromium.MachPortRendezvousServer."))\n')
})

const cache = process.platform === 'darwin' ? 'Library/Caches' : '.cache'
const [shell] = globSync(join(homedir(), cache, 'ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell'))

for (const browser of [true, false]) {
  test(`Playwright's browser ${browser ? 'runs' : "doesn't run"} in a job that ${browser ? 'asked' : "didn't ask"} for one`, { skip: (!browser && onlyMac) || (!shell && "Playwright's browser isn't installed") }, async (t) => {
    const { tempDir, policy, run } = pretendHome(t)
    policy.browser = browser
    const { stdout, stderr } = await run([shell!, '--headless', '--no-sandbox', `--user-data-dir=${tempDir}/profile`, '--dump-dom', 'data:text/html,hello'])
    if (browser) assert.match(stdout, /hello<\/body>/, stderr)
    else assert.match(stderr, /MachPortRendezvousServer.*Permission denied/)
  })
}
