import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { buildFailures } from '../src/checks/build-output.ts'
import type { Room, Rooms } from '../src/checks/rooms.ts'
import { NotBuilt, openSite } from '../src/checks/site.ts'
import { assertInstalled, install } from '../src/install.ts'
import { packagesIn } from '../src/lock-file.ts'
import { serve } from '../src/serve.ts'

const write = (folder: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), text)
  }
}

/** A project whose Next.js is a small program that prints what it was asked to do. */
function pretendProject(t: TestContext, next: string): string {
  const folder = tempFolder(t)
  setEnv(t, { TMPDIR: tempFolder(t) })
  write(folder, { 'package.json': '{ "type": "commonjs" }', 'node_modules/next/dist/bin/next': next })
  return folder
}

const NEXT = `
  const [command, ...options] = process.argv.slice(2)
  console.log('next', command, options.join(' ').replace(/\\d+$/, 'PORT'))
  if (command !== 'build') require('node:http').createServer((_, response) => response.end([command, process.env.NEXT_TELEMETRY_DISABLED].join())).listen(options.at(-1), '127.0.0.1')`

test('serves a project while it changes, or as it was built, and cleans up', async (t) => {
  const folder = pretendProject(t, NEXT)
  for (const [mode, answer, printed] of [
    ['dev', 'dev,1', 'next dev --hostname 127.0.0.1 --port PORT\n'],
    ['built', 'start,1', 'next build \nnext start --hostname 127.0.0.1 --port PORT\n'],
  ] as const) {
    const site = await serve(folder, mode)
    assert.equal(await (await fetch(site.url)).text(), answer)
    await site.stop()
    assert.equal(await site.ended, printed)
    assert.deepEqual(readdirSync(tmpdir()).filter((name) => name.startsWith('studio-site-')), [])
  }
})

test('a project that cannot be built says why, and nothing is left', async (t) => {
  const folder = pretendProject(t, 'console.log("Type error in src/app/page.tsx:3"); process.exit(1)')
  await assert.rejects(serve(folder, 'built'), /Type error in src\/app\/page\.tsx:3/)
  assert.deepEqual(readdirSync(tmpdir()).filter((name) => name.startsWith('studio-site-')), [])
})

test('a slow computer gets a second and longer try, and what never gets ready says why', async (t) => {
  // The first build takes too long, as on a busy computer.
  const copy = pretendProject(t, `
    const { existsSync, writeFileSync } = require('node:fs')
    const isSlow = process.env.NEVER || !existsSync(process.env.DATABASE_FILE + '.tried')
    writeFileSync(process.env.DATABASE_FILE + '.tried', '')
    if (process.argv[2] === 'build' && isSlow) setInterval(() => {}, 1000)
    else {${NEXT}}`)
  const own = tempFolder(t)
  const [home, temp, shared] = ['home', 'temp', 'shared'].map((name) => join(own, name)) as [string, string, string]
  for (const each of [home, temp, shared]) mkdirSync(each)
  const rooms = { shared: async () => shared } as unknown as Rooms
  const room = (env: Record<string, string>): Room => ({ folder: copy, env, policy: { workingCopy: copy, agentHome: home, tempDir: temp, readable: [], hosts: [], localPorts: [] }, result: undefined as never })
  const site = await openSite(copy, rooms, room({}), t.signal, [2000, 20_000])
  assert.match(await (await fetch(`http://127.0.0.1:${site.port}`)).text(), /^start/)
  assert.match(site.printed(), /next start/)
  await site.stop()
  await assert.rejects(openSite(copy, rooms, room({ NEVER: '1' }), t.signal, [300, 600]), (error) => error instanceof NotBuilt && /second try.*repeat itself without end/.test(buildFailures(error.output).join()))
  await assert.rejects(openSite(copy, rooms, room({}), AbortSignal.abort(new Error('enough')), [300, 600]), /enough/)
})

const lock = (resolved: string) => JSON.stringify({
  name: 'x', version: '1.0.0', lockfileVersion: 3, requires: true,
  packages: {
    '': { name: 'x', version: '1.0.0', dependencies: { left: '1.0.0' } },
    'node_modules/left': { version: '1.0.0', resolved, integrity: 'sha512-AAAA' },
  },
})
const MANIFEST = '{ "name": "x", "version": "1.0.0", "dependencies": { "left": "1.0.0" } }'

test('a package that does not come from the registry is refused before npm starts', async (t) => {
  const folder = tempFolder(t)
  const refuses = async (packages: object, reason: RegExp) => {
    write(folder, { 'package.json': MANIFEST, 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages }) })
    await assert.rejects(install(tempFolder(t), folder), reason)
  }
  await refuses(JSON.parse(lock('https://packages.example/left-1.0.0.tgz')).packages, /may only come from registry\.npmjs\.org.*packages\.example/)
  const good = { version: '1.0.0', resolved: 'https://registry.npmjs.org/left/-/left-1.0.0.tgz', integrity: 'sha512-AAAA' }
  await refuses({ 'node_modules/left': { ...good, resolved: 'file:../left' } }, /file:\.\.\/left/)
  await refuses({ 'node_modules/left': { ...good, resolved: 'http://registry.npmjs.org/left.tgz' } }, /may only come from/)
  await refuses({ 'node_modules/left': { ...good, resolved: undefined } }, /without saying from where/)
  await refuses({ 'node_modules/left': { ...good, integrity: undefined } }, /no fingerprint/)
  await refuses({ 'node_modules/left': { resolved: 'own/left', link: true } }, /a folder of its own/)
  await refuses({ 'node_modules/../../left': good }, /a folder of its own/)
  write(folder, { 'package-lock.json': 'oops' })
  await assert.rejects(install(tempFolder(t), folder), /package-lock\.json is missing or damaged/)
})

test('installing runs no script, takes no settings from the project or from an earlier install, and passes on what npm says', async (t) => {
  const [folder, home] = [tempFolder(t), tempFolder(t)]
  const manifest = '{ "name": "x", "version": "1.0.0", "scripts": { "postinstall": "touch ran" } }'
  write(folder, { 'package.json': MANIFEST, 'package-lock.json': '{ "name": "x", "version": "1.0.0", "lockfileVersion": 3, "packages": { "": { "name": "x", "version": "1.0.0" } } }' })
  await assert.rejects(install(home, folder), /npm said:[^]*package-lock\.json/)
  // These settings would send npm elsewhere, or make every later install start with them.
  const settings = `ignore-scripts=false\nregistry=http://127.0.0.1:9/\nuserconfig=${join(home, 'npm/.npmrc')}\n`
  write(home, { 'npm/.npmrc': 'global=true\n', 'npm/cache/.npmrc': 'global=true\n' })
  write(folder, { 'package.json': manifest, '.npmrc': settings, 'node_modules/old/package.json': '{}' })
  await install(home, folder)
  assert.ok(!existsSync(join(folder, 'ran')))
  assert.deepEqual(readdirSync(join(folder, 'node_modules')), [], 'what was there before is gone')
  assert.deepEqual(readdirSync(join(folder, '.studio')), [])
  assert.deepEqual(readdirSync(join(home, 'npm')).toSorted(), ['.npmrc', 'cache'])
  await assert.rejects(install(home, folder, AbortSignal.abort(new Error('enough'))), /enough/)
})

test('a package of the lock file that is not there afterwards is an error, unless it is for another computer', async (t) => {
  const folder = tempFolder(t)
  const left = { version: '1.0.0', resolved: 'https://registry.npmjs.org/left/-/left-1.0.0.tgz', integrity: 'sha512-AAAA' }
  const lockWith = (entry: object) => JSON.stringify({ name: 'x', version: '1.0.0', lockfileVersion: 3, packages: { '': { name: 'x', version: '1.0.0', optionalDependencies: { left: '1.0.0' } }, 'node_modules/left': { ...left, optional: true, ...entry } } })
  write(folder, { 'package.json': '{ "name": "x", "version": "1.0.0", "optionalDependencies": { "left": "1.0.0" } }', 'package-lock.json': lockWith({ os: ['plan9'] }) })
  await install(tempFolder(t), folder)
  assert.deepEqual(packagesIn(lockWith({ os: ['plan9'] })).map(({ mayBeMissing }) => mayBeMissing), [true])
  assert.deepEqual(packagesIn(lockWith({ os: [process.platform], cpu: [process.arch] })).map(({ mayBeMissing }) => mayBeMissing), [false])
  await mkdir(join(folder, 'node_modules/left'), { recursive: true })
  await assert.rejects(assertInstalled(folder, packagesIn(lockWith({ os: [process.platform] }))), /node_modules\/left from package-lock\.json isn't there/)
  write(folder, { 'node_modules/left/package.json': '{ "version": "0.9.0" }' })
  await assert.rejects(assertInstalled(folder, packagesIn(lockWith({ os: [process.platform] }))), /node_modules\/left/)
  write(folder, { 'node_modules/left/package.json': '{ "version": "1.0.0" }' })
  await assertInstalled(folder, packagesIn(lockWith({ os: [process.platform] })))
})
