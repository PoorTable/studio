import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { listen, setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { AGENTS, findCommand, forgetKey, installAgent, isPlanSignIn, launchFor, MODELS, modelsOn, programsFolder } from '../src/index.ts'
import { ownTempFolder } from './own-temp.ts'

ownTempFolder()

test('every agent is pinned, with a checksum for all that comes with it', () => {
  for (const { id, packages, sizes } of Object.values(AGENTS)) {
    const folder = join(import.meta.dirname, '../programs', id)
    const wanted = Object.fromEntries(packages.map((each) => [each.slice(0, each.lastIndexOf('@')), each.slice(each.lastIndexOf('@') + 1)]))
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).dependencies, wanted)
    const { packages: { '': own, ...others } } = JSON.parse(readFileSync(join(folder, 'package-lock.json'), 'utf8'))
    assert.deepEqual(own.dependencies, wanted)
    for (const [name, each] of Object.entries<{ resolved: string; integrity: string }>(others)) {
      assert.match(each.resolved, /^https:\/\/registry\.npmjs\.org\//, name)
      assert.match(each.integrity, /^sha512-/, name)
    }
    assert.deepEqual(Object.keys(sizes).sort(), ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64'])
    assert.ok(packages.every((each) => /@\d+\.\d+\.\d+$/.test(each)))
  }
})

/** Real npm, a registry on this computer whose only package is made up, and the list that names it. */
async function madeUp(t: TestContext, isAsListed: boolean) {
  const root = tempFolder(t)
  setEnv(t, { STUDIO_HOME: join(root, 'studio'), SOME_API_KEY: 'sk-made-up-1' })
  const [name, version, bin] = ['@opencode/cli', '2.6.7', { opencode: 'run.js' }]
  mkdirSync(join(root, 'package'))
  // Its script tries to leave a file outside, and shows which variables it got.
  const scripts = { postinstall: `env > variables; touch '${root}/escaped' || true` }
  writeFileSync(join(root, 'package/package.json'), JSON.stringify({ name, version, bin, scripts }))
  writeFileSync(join(root, 'package/run.js'), '#!/usr/bin/env node\nconsole.log("made up")\n')
  execFileSync('tar', ['-czf', join(root, 'package.tgz'), '-C', root, 'package'])
  const archive = readFileSync(join(root, 'package.tgz'))
  const asked: string[] = []
  const port = await listen(t, createServer(({ url }, response) => {
    asked.push(url!)
    response.end(archive)
  }))
  const list = join(root, 'list')
  mkdirSync(list)
  const dependencies = { [name]: version }
  // The list names this registry itself. The oldest npm that Studio supports would ask another one over https.
  const integrity = `sha512-${createHash('sha512').update(isAsListed ? archive : 'something else').digest('base64')}`
  writeFileSync(join(list, 'package.json'), JSON.stringify({ private: true, dependencies }))
  writeFileSync(join(list, 'package-lock.json'), JSON.stringify({ name: 'opencode', lockfileVersion: 3, requires: true, packages: {
    '': { dependencies }, [`node_modules/${name}`]: { version, resolved: `http://127.0.0.1:${port}/${name}/-/cli-${version}.tgz`, integrity, hasInstallScript: true, bin },
  } }))
  return { root, asked, local: { port, list } }
}

test('installs with real npm into Studio\'s own folder, confined, and starts from there', async (t) => {
  const { root, asked, local } = await madeUp(t, true)
  setEnv(t, { PATH: '/usr/bin:/bin' })
  for (const old of ['.opencode-from-a-crash', 'opencode-0.0.1', 'claude-0.0.1']) mkdirSync(join(programsFolder(), old), { recursive: true })
  await installAgent('opencode', { local })
  assert.deepEqual(asked, ['/@opencode/cli/-/cli-2.6.7.tgz'])
  assert.deepEqual(readdirSync(programsFolder()).sort(), ['claude-0.0.1', 'opencode-2.6.7'])
  const modules = join(programsFolder(), 'opencode-2.6.7/node_modules')
  assert.doesNotMatch(readFileSync(join(modules, '@opencode/cli/variables'), 'utf8'), /sk-made-up/)
  assert.ok(!existsSync(join(root, 'escaped')))
  const { command, readable } = launchFor('deepseek', { passEnv: [] })
  assert.deepEqual(command, [join(modules, '@opencode/cli/run.js'), 'acp'])
  assert.deepEqual(readable, [modules])
})

test('npm refuses what isn\'t the pinned package, and nothing of it stays', async (t) => {
  const { local } = await madeUp(t, false)
  await assert.rejects(installAgent('opencode', { local }), (error: Error) => {
    assert.equal(error.name, 'SetupError')
    assert.match(error.message, /^OpenCode couldn't be installed\. .*npm said:\n.*EINTEGRITY/s)
    return true
  })
  assert.deepEqual(readdirSync(programsFolder()), [])
})

test('an agent that the user has already is used instead', (t) => {
  const root = tempFolder(t)
  const home = join(root, 'studio')
  setEnv(t, { STUDIO_HOME: home, PATH: root })
  const own = join(home, 'programs/opencode-2.6.7/node_modules/.bin')
  mkdirSync(own, { recursive: true })
  writeFileSync(join(own, 'opencode'), '', { mode: 0o755 })
  assert.equal(findCommand('opencode', 'opencode'), join(own, 'opencode'))
  writeFileSync(join(root, 'opencode'), '', { mode: 0o755 })
  assert.equal(findCommand('opencode', 'opencode'), join(root, 'opencode'))
})

test('a key that Codex kept as its sign-in is no plan, and goes, but never through a link', (t) => {
  const root = tempFolder(t)
  const file = MODELS.chatgpt.signIn!.file
  const home = (name: string, text: string) => {
    mkdirSync(join(root, name, '.codex'), { recursive: true })
    writeFileSync(join(root, name, file), text)
    return join(root, name)
  }
  const plan = home('plan', '{"OPENAI_API_KEY":null,"tokens":{"id_token":"x"}}')
  const key = home('key', '{"OPENAI_API_KEY":"sk-made-up-1"}')
  assert.deepEqual([isPlanSignIn(plan, file), isPlanSignIn(key, file), isPlanSignIn(join(root, 'none'), file)], [true, false, false])
  const linked = join(root, 'linked')
  mkdirSync(linked)
  execFileSync('ln', ['-s', join(key, '.codex'), join(linked, '.codex')])
  for (const each of [linked, plan]) forgetKey(each, file)
  assert.ok(existsSync(join(key, file)) && existsSync(join(plan, file)))
  forgetKey(key, file)
  assert.ok(!existsSync(join(key, file)))
})

test('lists the models that a server on this computer has', async (t) => {
  const port = await listen(t, createServer(({ url }, response) => response.end(url === '/api/tags' ? '{"models":[{"name":"qwen3:8b"},{"name":7},null]}' : '{}')))
  assert.deepEqual(await modelsOn('ollama', port), ['qwen3:8b'])
  assert.deepEqual(await modelsOn('lmstudio', port), [])
})
