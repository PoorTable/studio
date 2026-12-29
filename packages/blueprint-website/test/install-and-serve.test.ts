import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { install } from '../src/install.ts'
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

const lock = (resolved: string) => JSON.stringify({
  name: 'x', version: '1.0.0', lockfileVersion: 3, requires: true,
  packages: {
    '': { name: 'x', version: '1.0.0', dependencies: { left: '1.0.0' } },
    'node_modules/left': { version: '1.0.0', resolved, integrity: 'sha512-AAAA' },
  },
})
const MANIFEST = '{ "name": "x", "version": "1.0.0", "dependencies": { "left": "1.0.0" } }'

test('a package from another server is refused, and the message names the server', async (t) => {
  const folder = tempFolder(t)
  // A project's own settings can't open another way out.
  write(folder, { 'package.json': MANIFEST, 'package-lock.json': lock('https://packages.example/left-1.0.0.tgz'), '.npmrc': 'fetch-retries=0\nignore-scripts=false\n' })
  await assert.rejects(install(tempFolder(t), folder), /may only come from registry\.npmjs\.org.*packages\.example:443/)
})

test('installing runs no script, and passes on what npm says', async (t) => {
  const [folder, home] = [tempFolder(t), tempFolder(t)]
  write(folder, { 'package.json': '{ "name": "x", "version": "1.0.0", "scripts": { "postinstall": "touch ran" } }' })
  await assert.rejects(install(home, folder), /npm said:[^]*package-lock\.json/)
  write(folder, { 'package-lock.json': '{ "name": "x", "version": "1.0.0", "lockfileVersion": 3, "packages": { "": { "name": "x", "version": "1.0.0" } } }', '.npmrc': 'ignore-scripts=false\n' })
  await install(home, folder)
  assert.ok(!existsSync(join(folder, 'ran')))
  await assert.rejects(install(home, folder, AbortSignal.abort(new Error('enough'))), /enough/)
})
