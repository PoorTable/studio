import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { assertStopped, freePort, listen } from '../../boundary/test/helpers.ts'
import { cookieIn, fakeStudio, secretIn, send } from '../../page/test/fixture.ts'
import { serveAt } from '../src/open.ts'
import { computer, fakeAgent } from './fixture.ts'

const { studioFolders } = ownTempFolder()
const ADDRESS = /http:\/\/127\.0\.0\.1:\d+\/\?key=\S+/g

/** Instead of a browser. It uses the address, as a browser would, or only notes it. */
const browser = (command: string) => Object.fromEntries(['open', 'xdg-open'].map((name) => [name, command]))
const OPENS = browser('echo "$1" >> "$STUDIO_HOME/../opened"; exec /usr/bin/curl -s -o /dev/null "$1"')

function started(t: TestContext, child: ChildProcess) {
  t.after(() => child.kill('SIGKILL'))
  const said = { out: '', errors: '' }
  child.stdout!.setEncoding('utf8').on('data', (text: string) => { said.out += text })
  child.stderr!.setEncoding('utf8').on('data', (text: string) => { said.errors += text })
  const ended = new Promise<number | null>((done) => child.on('exit', done))
  return {
    said, ended,
    says: (words: RegExp) => t.waitFor(() => assert.match(said.out, words, said.errors), { timeout: 20_000 }),
    addresses: (): string[] => said.out.match(ADDRESS) ?? [],
    stop: () => (child.kill('SIGINT'), ended),
  }
}

/** What the page does after it was opened. */
async function visit(address: string) {
  const { port, pathname, search, origin } = new URL(address)
  const opened = await send(Number(port), 'GET', pathname + search, { 'sec-fetch-site': 'none' })
  const own = { cookie: cookieIn(opened), 'studio-secret': secretIn(opened), 'sec-fetch-site': 'same-origin' }
  return {
    status: opened.status,
    get: async (path: string) => JSON.parse((await send(Number(port), 'GET', path, own)).text),
    post: (path: string, body: unknown) => send(Number(port), 'POST', path, { ...own, origin, 'content-type': 'application/json' }, JSON.stringify(body)),
  }
}

test('studio serves its page, says where things lie, and Ctrl+C leaves nothing behind', async (t) => {
  const { root, home, start } = computer(t)
  const apps = join(root, 'apps')
  const studio = started(t, start(['--no-open', '--port', '0'], { STUDIO_APPS: apps }))
  await studio.says(/Press Ctrl\+C to stop/)
  assert.ok(studio.said.out.includes(home) && studio.said.out.includes(apps), studio.said.out)
  const page = await visit(studio.addresses()[0]!)
  assert.equal(page.status, 200)
  assert.deepEqual((await page.get('/api/models')).map(({ id }: { id: string }) => id), ['claude', 'chatgpt', 'deepseek', 'local'])
  assert.deepEqual((await page.get('/api/lessons')).lessons, [])
  await studio.says(/loses its way/)

  assert.equal(await studio.stop(), 0, studio.said.errors)
  assert.ok(!existsSync(join(home, 'address.json')))
  await assert.rejects(visit(studio.addresses()[0]!), /ECONNREFUSED/)
  assert.doesNotMatch(studio.said.errors, /\n {4}at /)
})

test('it opens the browser, and a second one leads to the first', async (t) => {
  const { root, start, studio } = computer(t, OPENS)
  const first = started(t, start(['--port', '0'], { STUDIO_APPS: join(root, 'apps') }))
  await first.says(/^Studio is open in your browser\./)
  const opened = () => readFileSync(join(root, 'opened'), 'utf8').trim().split('\n')
  assert.equal(opened().length, 1)
  assert.ok(!first.addresses().includes(opened()[0]!), 'an address that was used already is of no use to anyone')

  const second = await studio([], { env: { STUDIO_APPS: join(root, 'apps') } })
  assert.equal(second.code, 0, second.stderr)
  assert.match(second.stdout, /^Studio is running already\. It's open in your browser\.\n$/)
  assert.equal(opened()[1], first.addresses()[0])

  const third = await studio(['--no-open'])
  assert.equal((await visit(third.stdout.match(ADDRESS)![0])).status, 200)
  assert.equal(await first.stop(), 0)
})

test('without a browser, it prints the address', async (t) => {
  const { root, start } = computer(t, browser('exit 3'))
  const studio = started(t, start(['--port', '0'], { STUDIO_APPS: join(root, 'apps') }))
  await studio.says(/^Open this address in your browser\. It works once:\n {2}http/)
  assert.equal((await visit(studio.addresses()[0]!)).status, 200)
  assert.equal(await studio.stop(), 0)
})

test('it takes the next port when its usual one is in use, but not when the user chose one', async (t) => {
  const taken = await listen(t, createServer())
  const free = await freePort()
  const page = await serveAt([taken, free], fakeStudio().studio, () => {})
  t.after(() => page.close())
  assert.equal(new URL(page.url).port, String(free))
  await assert.rejects(serveAt([taken], fakeStudio().studio, () => {}), { name: 'SetupError', message: /in use/ })
})

test('a port that is taken is a plain message', async (t) => {
  const { root, studio } = computer(t)
  const port = await listen(t, createServer())
  const taken = await studio(['--no-open', '--port', String(port)], { env: { STUDIO_APPS: join(root, 'apps') } })
  assert.deepEqual([taken.stderr, taken.code], [`Port ${port} is in use by another program. Choose another one.\n`, 2])
  const wrong = await studio(['--port', 'nine'])
  assert.deepEqual([wrong.stderr, wrong.code], ['--port takes a number from 0 to 65535. With 0, Studio picks one.\n', 2])
})

test('an app starts with the chosen agent, and Ctrl+C stops its job', async (t) => {
  const loop = 'while :; do echo x >> "$HOME/beat"; sleep 0.1; done'
  const { root, home, start } = computer(t, fakeAgent('codex-acp', [{ run: ['sh', '-c', `(${loop}) >/dev/null 2>&1 &`] }, { waitForCancel: true }]))
  const studio = started(t, start(['--no-open', '--port', '0'], { STUDIO_APPS: join(root, 'apps'), OPENAI_API_KEY: 'sk-test-1' }))
  await studio.says(ADDRESS)
  const page = await visit(studio.addresses()[0]!)
  assert.equal((await page.post('/api/apps', { idea: 'A page about my cat' })).status, 201)
  const beat = join(home, 'agents/chatgpt/beat')
  await t.waitFor(() => assert.ok(existsSync(beat), 'the agent never started'), { timeout: 20_000 })
  assert.deepEqual(readdirSync(join(root, 'apps')), ['about-cat'])

  assert.equal(await studio.stop(), 0, studio.said.errors)
  await assertStopped(beat)
  assert.deepEqual(studioFolders(), [])
})
