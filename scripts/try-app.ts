// Builds the app and tries it with folders of its own: node scripts/try-app.ts [--built] [--pictures FOLDER]
//
// It runs in the background, starts no real agent, and opens nothing outside. With --built, it takes the app as it is.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtempDisposable } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { assertStopped, freePort } from '../packages/boundary/test/helpers.ts'
import { fakeAgent } from '../packages/cli/test/fixture.ts'
import { ROOT } from './compile.ts'
import { startWatched, until, type Page } from './devtools.ts'

const { values: { built, pictures } } = parseArgs({ options: { built: { type: 'boolean', default: false }, pictures: { type: 'string' } } })
const isMac = process.platform === 'darwin'
if (!built) execFileSync(process.execPath, [join(ROOT, 'scripts/build-app.ts'), '--no-image'], { stdio: 'inherit' })
if (pictures) mkdirSync(pictures, { recursive: true })

// In the home folder, which the sandbox hides from jobs, and with a space in its path.
const cache = join(homedir(), '.cache')
mkdirSync(cache, { recursive: true })
await using place = await mkdtempDisposable(join(cache, 'studio-app-'))
const root = realpathSync(place.path)
const folder = join(root, 'A folder with spaces')
mkdirSync(folder)
const app = join(folder, isMac ? 'Studio.app' : 'Studio')
execFileSync('cp', [isMac ? '-Rc' : '-R', join(ROOT, 'build', isMac ? 'Studio.app' : `Studio-0.1.0-linux-${process.arch}`), app])
const program = join(app, isMac ? 'Contents/MacOS/Studio' : 'studio')
const resources = join(app, isMac ? 'Contents/Resources' : 'resources')

/** What a double click gives an app, and programs that only the login shell knows. */
function computer(name: string) {
  const [own, bin, home, apps] = [join(root, name), join(root, name, 'bin'), join(root, name, 'home'), join(root, name, 'apps')]
  for (const path of [bin, apps]) mkdirSync(path, { recursive: true })
  const put = (file: string, script: string) => {
    writeFileSync(file, `#!/bin/sh\n${script}\n`)
    chmodSync(file, 0o755)
  }
  // The agent notes which Node runs it, and goes on until it's stopped.
  // It also ends when this script says so, or has removed its folder.
  const loop = 'while [ ! -e "$HOME/enough" ] && echo x >> "$HOME/beat"; do sleep 0.1; done'
  const agent = fakeAgent('codex-acp', [{ run: ['node', '-e', 'require("node:fs").writeFileSync(process.env.HOME + "/node", process.execPath)'] }, { run: ['sh', '-c', `(npm --version > "$HOME/npm" 2>&1; printenv OPENAI_API_KEY > "$HOME/key"; ${loop}) >/dev/null 2>&1 &`] }, { waitForCancel: true }])
  for (const [file, script] of Object.entries(agent)) put(join(bin, file), typeof script === 'string' ? script : script(bin))
  for (const browser of ['open', 'xdg-open']) put(join(bin, browser), `echo "$@" >> '${own}/opened'`)
  put(join(own, 'shell'), `export PATH='${bin}':$PATH\neval "$2"`)
  const env: NodeJS.ProcessEnv = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: homedir(), TMPDIR: process.env.TMPDIR, SHELL: join(own, 'shell'), STUDIO_HOME: home, STUDIO_APPS: apps, OPENAI_API_KEY: 'sk-test-1',
    // None of these may change what the app is.
    ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--require=/no/such/file',
    ...(!isMac && { DISPLAY: process.env.DISPLAY, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR }),
  }
  const start = (...args: string[]) => {
    // With the system's key store, it would write into the real one and could ask the user for a password.
    const running = startWatched(program, ['--background', '--no-keychain', ...args], env, '/')
    started.push(running)
    return running
  }
  return { own, home, apps, env, start }
}

const started: ReturnType<typeof startWatched>[] = []
const done = (text: string) => console.log(`✓ ${text}`)
const isStudio = (target: { url: string }) => /^http:\/\/127\.0\.0\.1:\d+\//.test(target.url)
const stillRunning = () => execFileSync('ps', ['-axo', 'pid=,command=']).toString().split('\n').filter((line) => line.includes(root) && !line.includes('ps -axo'))
const picture = async (page: Page, name: string, ...size: [number?, number?]) => { if (pictures) await page.picture(join(pictures, `${name}.png`), ...size) }
const text = (page: Page) => page.read<string>('document.body.innerText')

try {
  await realStudio()
  await setUpByClicking()
  await madeUpApps()
} finally {
  for (const { child } of started) child.kill('SIGKILL')
  await until(() => assert.deepEqual(stillRunning(), []), 15_000)
}
done('Nothing of it is left')

/** The whole app with its real engine, and one agent that is made up. */
async function realStudio(): Promise<void> {
  const { own, home, env, start } = computer('real')
  const studio = start()
  const page = await studio.page(await studio.target(isStudio, 'Studio\'s page'))
  await until(async () => assert.match(await text(page), /What do you want to build\?/))
  await picture(page, 'real')
  done('The window shows the start page')

  assert.deepEqual(await page.read('[typeof require, typeof process, typeof module, Object.keys(window.studioApp).sort().join()]'), ['undefined', 'undefined', 'undefined', 'openReport,removeKey,saveKey,showFolder'])
  assert.match(await page.read('window.studioApp.showFolder("x").then(() => "done", String)'), /Studio doesn't do this/)
  assert.ok(!existsSync(join(home, 'address.json')))
  assert.ok(!stillRunning().some((line) => line.includes('key=')), 'the address is in the list of processes')
  done('The page has nothing of Node, and nobody else learns its address')

  const second = spawnSync(program, ['--background', '--no-keychain'], { env, cwd: '/', timeout: 20_000 })
  assert.equal(second.status, 0, String(second.stderr))
  assert.equal(studio.child.exitCode, null)
  done('A second start leads to the one that is running')

  await page.read('document.querySelector("#idea").focus()')
  await page.send('Input.insertText', { text: 'A page about my cat' })
  await until(async () => assert.equal(await page.read('document.querySelector("#idea").value'), 'A page about my cat'))
  await page.read('document.querySelector("select").value = "chatgpt"; document.querySelector("select").dispatchEvent(new Event("change", { bubbles: true }))')
  await page.click('button[type="submit"]')
  const agentHome = join(home, 'agents/chatgpt')
  await until(() => assert.ok(existsSync(join(agentHome, 'beat')), readFileSync(join(home, 'app.log'), 'utf8')), 60_000)
  assert.equal(readFileSync(join(agentHome, 'node'), 'utf8'), join(resources, 'node/bin/node'))
  assert.match(readFileSync(join(agentHome, 'npm'), 'utf8'), /^\d+\.\d+\.\d+\s*$/)
  await picture(page, 'working')
  done('A confined job runs with the Node and the npm inside the app')

  const engine = stillRunning().find((line) => line.includes('/app/src/engine.js'))
  process.kill(Number.parseInt(engine!), 'SIGKILL')
  const status = await studio.page(await studio.target(({ url }) => url.startsWith('studio-app://status/'), 'the message that Studio stopped'))
  await until(async () => assert.match(await text(status), /Studio stopped/))
  await picture(status, 'stopped')
  await until(() => assert.ok(!stillRunning().some((line) => line.includes('codex-acp')), 'the agent is still running'))
  await until(() => assertStopped(join(agentHome, 'beat'))) // What the agent started in the background as well.
  await status.click('.button')
  const again = await studio.page(await studio.target(isStudio, 'Studio\'s page after a new start'))
  await until(async () => assert.match(await text(again), /page about my cat/i))
  done('When the engine dies, the window says so and starts it again')

  const before = readFileSync(join(agentHome, 'beat')).length
  await until(() => assert.ok(readFileSync(join(agentHome, 'beat')).length > before, 'the app didn\'t go on'), 60_000)
  studio.child.kill('SIGTERM')
  assert.equal(await studio.ended, 0, studio.says.all)
  await assertStopped(join(agentHome, 'beat'))
  await until(() => assert.deepEqual(stillRunning(), []), 15_000)
  done('Quitting ends everything')

  const [forPage, forNode] = [await freePort(), await freePort()]
  const killed = start(`--remote-debugging-port=${forPage}`, `--inspect=${forNode}`)
  await killed.target(isStudio, 'Studio\'s page')
  for (const port of [forPage, forNode]) await assert.rejects(fetch(`http://127.0.0.1:${port}/json/list`), `port ${port} lets others in`)
  done('No option opens a port that lets others into the window')
  killed.child.kill('SIGKILL')
  await until(() => assert.deepEqual(stillRunning(), []), 30_000)
  done('So does the end of the window\'s process')
  assert.ok(!existsSync(join(own, 'opened')), 'something was opened outside')
  done('No address was opened in a browser')
}

/** From a new computer to a model at work, without a terminal. What would download something is a stand-in. */
async function setUpByClicking(): Promise<void> {
  const { own, home, apps, env, start } = computer('setup')
  const KEY = `sk-made-up-${randomUUID()}`
  env.PLAYWRIGHT_BROWSERS_PATH = join(own, 'browsers')
  const bin = join(resources, 'node/bin')
  const [npm, npx] = ['npm', 'npx'].map((name) => join(bin, name)) as [string, string]
  for (const file of [npm, npx]) renameSync(file, `${file}.real`)
  const standIn = (file: string, script: string) => writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  standIn(npm, 'echo "npm $*" > asked; mkdir -p node_modules/.bin; printf "#!/bin/sh\\n" > node_modules/.bin/claude-agent-acp; chmod +x node_modules/.bin/claude-agent-acp')
  standIn(npx, `echo "npx $*" > '${own}/asked'; mkdir -p "$PLAYWRIGHT_BROWSERS_PATH/chromium_headless_shell-1260"; touch "$PLAYWRIGHT_BROWSERS_PATH/chromium_headless_shell-1260/INSTALLATION_COMPLETE"`)
  try {
    const studio = start()
    const page = await studio.page(await studio.target(isStudio, 'Studio\'s page'))
    const says = (words: RegExp) => until(async () => assert.match(await text(page), words))
    await says(/Three steps before your first app/)
    await page.read('location.hash = "#/setup/tools"')
    await says(/Runs\s+npx --yes playwright@/)
    assert.ok(!existsSync(join(own, 'asked')) && !existsSync(join(home, 'programs')), 'something started before a click')
    await page.click('[aria-label="Install A browser for the checks"]')
    await says(/Opens your website and tests it\. It's on this computer/)
    assert.match(readFileSync(join(own, 'asked'), 'utf8'), /^npx --yes playwright@\d+\.\d+\.\d+ install chromium-headless-shell$/m)

    await page.read('location.hash = "#/setup/claude"')
    await until(async () => assert.ok(await page.read('!!document.querySelector(".set-up")')))
    // Whoever works on Studio may have it already.
    if (!/Claude Code is on this computer/.test(await text(page))) {
      await page.click('[aria-label="Install Claude Code"]')
      await says(/Claude Code is on this computer/)
      assert.equal(readFileSync(join(home, 'programs/claude-0.120.1/asked'), 'utf8').trim(), 'npm ci --no-audit --no-fund')
    }
    done('The browser and an agent get installed with a click, into their own folders')

    await page.read('location.hash = "#/setup/chatgpt"')
    await until(async () => assert.match(await page.read('document.querySelector(".set-up")?.ariaLabel ?? ""'), /ChatGPT/))
    await new Promise((resolve) => setTimeout(resolve, 1200))
    assert.match(await page.read(`window.studioApp.saveKey('chatgpt', '${'x'.repeat(30)}').then(() => 'done', String)`), /Studio doesn't do this/, 'a key was saved without a click')
    await page.read('document.querySelector("input[type=password]").focus()')
    await page.send('Input.insertText', { text: KEY })
    await page.click('.key button[type="submit"]')
    await says(/Kept until you quit Studio/)
    const shows = await page.read<string>('document.documentElement.outerHTML + [...document.querySelectorAll("input")].map(({ value }) => value).join() + JSON.stringify({ ...localStorage, ...sessionStorage })')
    assert.ok(!shows.includes(KEY), 'the page still has the key')
    assert.ok(!execFileSync('ps', ['-axo', 'command=']).toString().includes(KEY), 'the key is in the list of processes')

    await page.click('.test button')
    const agentHome = join(home, 'agents/chatgpt')
    await until(() => assert.ok(existsSync(join(agentHome, 'beat')), readFileSync(join(home, 'app.log'), 'utf8')), 60_000)
    assert.equal(readFileSync(join(agentHome, 'key'), 'utf8').trim(), KEY, 'the agent got another key')
    rmSync(join(agentHome, 'key')) // The agent wrote it there itself.
    await says(/ChatGPT is at work/)
    await page.click('[role="status"] .quiet')
    await until(() => assertStopped(join(agentHome, 'beat')))
    assert.equal(spawnSync('grep', ['-rl', KEY, home, apps]).stdout.toString(), '', 'the key is in a file')
    assert.ok(!existsSync(join(home, 'keys.json')))
    done('A key goes from the page to its agent, and stays nowhere else')

    await page.click('.set-up .buttons .quiet:last-child')
    await until(async () => assert.ok(await page.read('!!document.querySelector("input[type=password]")')))
    studio.child.kill('SIGTERM')
    assert.equal(await studio.ended, 0, studio.says.all)
    assert.ok(!existsSync(join(own, 'opened')))
  } finally {
    for (const file of [npm, npx]) renameSync(`${file}.real`, file)
  }
}

/** Windows for sites, reports and pictures, with apps that are made up. Nothing here is Studio's engine. */
async function madeUpApps(): Promise<void> {
  const { own, apps, env, start } = computer('demo')
  const engine = join(resources, 'studio/node_modules/@studio/app/src/engine.js')
  cpSync(engine, `${engine}.real`)
  writeFileSync(engine, `import ${JSON.stringify(join(ROOT, 'packages/app/test/demo-engine.ts'))}\n`)
  if (pictures) await firstStart(start, env)
  const studio = start()
  const page = await studio.page(await studio.target(isStudio, 'Studio\'s page'))
  await until(async () => assert.match(await text(page), /Your apps/))
  await picture(page, 'home')
  const { origin } = new URL(await page.read('location.href'))

  await page.read('location.hash = "#/apps/twosome/preview"')
  await until(async () => assert.match(await text(page), /Open site/))
  const frame = await until(async () => {
    const found = (await studio.targets()).find(({ type, url }) => type === 'iframe' && url.includes('localhost'))
    assert.ok(found, 'the preview isn\'t there')
    return found
  })
  assert.equal(await (await studio.page(frame)).read('typeof window.studioApp + document.cookie'), 'undefined')
  const asked: string[] = []
  const other = createServer((request, answer) => { asked.push(request.url!); answer.end('ok') }).listen(0, '127.0.0.1')
  await once(other, 'listening')
  await (await studio.page(frame)).read(`setTimeout(() => { location.href = 'http://localhost:${(other.address() as AddressInfo).port}/delete?data=1' }); 1`)
  await new Promise((resolve) => setTimeout(resolve, 500))
  other.close()
  assert.deepEqual(asked, [], 'the preview went to another program on this computer')
  const past = await page.send('Page.getNavigationHistory')
  assert.deepEqual((past.entries as { url: string }[]).filter(({ url }) => !url.startsWith(origin)), [], 'going back leads out of the page')
  done('A preview stays where it is, and going back can\'t strand anyone')
  await picture(page, 'building')
  await page.read('location.hash = "#/apps/choir-rota/look"')
  await until(async () => assert.ok(await page.read('!!document.querySelector(".directions")')))
  await picture(page, 'look')
  await page.read('location.hash = "#/apps/twosome/preview"')
  await until(async () => assert.match(await text(page), /Open site/))
  await page.click('.facts .button.dark')
  const site = await studio.page(await studio.target(({ url }) => url.startsWith('http://localhost:'), 'the site'))
  await until(async () => assert.match(await text(site), /Today, for both of you/))
  await picture(site, 'site', 1280, 860)
  assert.equal(await site.read('typeof window.studioApp + typeof require + document.cookie'), 'undefinedundefined')
  assert.equal(await site.read('Notification.requestPermission()'), 'denied')
  assert.match(await site.read('navigator.mediaDevices.getUserMedia({ video: true }).then(() => "a camera", String)'), /NotAllowed|NotFound|undefined/)
  assert.equal(await site.read(`fetch(${JSON.stringify(`${origin}/`)}, { credentials: 'include' }).then(() => 'read it', () => 'refused')`), 'refused')
  done('A site opens in a window of its own, with nothing of Studio\'s and no rights')

  // No click, so none of these may leave Studio or leave the site.
  for (const address of [`${origin}/`, 'file:///etc/passwd', 'https://example.com/', 'studio-report://app/plot-diary/index.html', 'x-apple.systempreferences:']) {
    const count = (await studio.targets()).filter(({ type }) => type === 'page').length
    await site.read(`window.open(${JSON.stringify(address)}); setTimeout(() => { location.href = ${JSON.stringify(address)} }); new Promise((done) => setTimeout(done, 300))`)
    assert.match(await site.read('location.href'), /^http:\/\/localhost:/, address)
    assert.equal((await studio.targets()).filter(({ type }) => type === 'page').length, count, address)
  }
  await site.read('location.href = "/week"').catch(() => {})
  await until(async () => assert.match(await text(site), /Your week, both of you/))
  done('It can\'t go anywhere else by itself')

  await page.read('location.hash = "#/apps/plot-diary/tests"')
  await until(async () => assert.match(await text(page), /Open the report/))
  await picture(page, 'done')
  await page.click('.pictures a')
  const shot = await studio.page(await studio.target(({ url }) => url.startsWith('studio-report://app/plot-diary/T1/'), 'a screenshot'))
  await until(async () => assert.ok((await shot.send('Page.getResourceTree')).frameTree.frame.mimeType === 'image/png'))
  await page.click('.buttons .quiet')
  const report = await studio.page(await studio.target(({ url }) => url === 'studio-report://app/plot-diary/index.html', 'the report'))
  await until(async () => {
    const { root: { children } } = await report.send('DOM.getDocument', { depth: -1 })
    assert.match(JSON.stringify(children), /test evidence/)
  })
  assert.notEqual((await studio.targets()).find(({ url }) => url.endsWith('plot-diary/index.html'))?.title, 'A script ran')
  await picture(report, 'report', 1280, 860)
  done('The report and the screenshots open in windows, and run nothing')

  await page.read('window.open("https://example.com/"); location.href = "https://example.com/"; new Promise((done) => setTimeout(done, 300))')
  assert.equal(new URL(await page.read('location.href')).origin, origin)
  rmSync(join(apps, 'plot-diary'), { recursive: true })
  studio.child.kill('SIGTERM')
  assert.equal(await studio.ended, 0, studio.says.all)
  cpSync(`${engine}.real`, engine)
  assert.ok(!existsSync(join(own, 'opened')))
}

/** Only for pictures: a made-up computer on which nothing is set up yet. */
async function firstStart(start: ReturnType<typeof computer>['start'], env: NodeJS.ProcessEnv): Promise<void> {
  env.STUDIO_DEMO = 'fresh'
  const studio = start()
  delete env.STUDIO_DEMO
  const page = await studio.page(await studio.target(isStudio, 'Studio\'s page'))
  await until(async () => assert.match(await text(page), /Three steps before your first app/))
  await picture(page, 'start')
  await page.read('location.hash = "#/setup/claude"')
  await until(async () => assert.ok(await page.read('!!document.querySelector(".set-up")')))
  await picture(page, 'install')
  await page.click('[aria-label="Install Claude Code"]')
  await until(async () => assert.match(await text(page), /Claude Code is on this computer/))
  await page.read('document.querySelector("main").scrollTo(0, 0)')
  await picture(page, 'setup')
  await page.read('location.hash = "#/setup/chatgpt"')
  await until(async () => assert.match(await text(page), /Sign in with ChatGPT/))
  await picture(page, 'plan', 420, 900)
  studio.child.kill('SIGTERM')
  assert.equal(await studio.ended, 0, studio.says.all)
}
