import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { assertStopped, tempFolder } from '../../boundary/test/helpers.ts'
import { pathOfShell, searchPath } from '../src/search-path.ts'

function shell(t: TestContext, script: string): string {
  const file = join(tempFolder(t), 'shell')
  writeFileSync(file, `#!/bin/sh\n${script}\n`)
  chmodSync(file, 0o755)
  return file
}
const env = { PATH: '/usr/bin:/bin', HOME: '/nowhere' }

test('takes PATH from the login shell, whatever else its settings print', async (t) => {
  const login = shell(t, 'echo "Welcome! PATH=/wrong"; export PATH="/of the user/bin:$PATH" SECRET=1; [ "$1" = -ilc ] && eval "$2"; echo Bye')
  assert.equal(await pathOfShell(login, env), '/of the user/bin:/usr/bin:/bin')
})

test('a shell that asks something, fails or is missing gives nothing, and leaves nothing running', async (t) => {
  const beat = join(tempFolder(t), 'beat')
  const started = performance.now()
  assert.equal(await pathOfShell(shell(t, `while :; do echo x >> '${beat}'; sleep 0.05; done`), env, 400), null)
  assert.ok(performance.now() - started < 3000)
  assert.ok(existsSync(beat))
  await assertStopped(beat)
  assert.equal(await pathOfShell(shell(t, 'exit 3'), env), null)
  assert.equal(await pathOfShell('/no/such/shell', env), null)
})

test('the app\'s own Node comes first, then the user\'s folders, then the usual ones', (t) => {
  const home = tempFolder(t)
  const path = searchPath({ first: ['/app/node/bin'], shell: `/mine:relative::${home}/.local/bin:/usr/bin`, own: '/usr/bin:/bin', home, platform: 'darwin' }).split(':')
  assert.deepEqual(path.slice(0, 5), ['/app/node/bin', '/mine', join(home, '.local/bin'), '/usr/bin', '/bin'])
  assert.ok(path.includes('/opt/homebrew/bin') && path.includes('/usr/sbin'))
  assert.equal(new Set(path).size, path.length)
  assert.ok(!path.includes('relative') && !path.includes(''))
})

test('without the shell, the usual folders are still there', (t) => {
  const home = tempFolder(t)
  for (const version of ['v22.1.0', 'v24.10.0', 'v24.9.0']) mkdirSync(join(home, '.nvm/versions/node', version), { recursive: true })
  const path = searchPath({ first: ['/app/node/bin'], shell: null, own: undefined, home, platform: 'linux' }).split(':')
  assert.equal(path[0], '/app/node/bin')
  assert.ok(path.includes('/usr/local/bin') && path.includes('/usr/bin') && !path.includes('/opt/homebrew/bin'))
  // Only nvm's own script knows which version counts, so it's the newest.
  assert.deepEqual(path.filter((folder) => folder.includes('.nvm')), [join(home, '.nvm/versions/node/v24.10.0/bin')])
})
