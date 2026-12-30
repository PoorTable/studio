// Builds the npm package, installs it into an empty folder as a user would, and tries it there:
// node scripts/try-package.ts
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { globSync } from 'node:fs'
import { mkdir, mkdtempDisposable, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const ROOT = join(import.meta.dirname, '..')
const BUILT = join(ROOT, 'build/package')
const run = (command: string, args: string[], cwd: string, env = process.env) => execFileSync(command, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

run(process.execPath, [join(ROOT, 'scripts/build-package.ts')], ROOT)
const [packed] = JSON.parse(run('npm', ['pack', '--json', '--silent', '--pack-destination', '..'], BUILT)) as { filename: string; files: { path: string }[] }[]
assert.ok(packed)

// npm leaves some files out by their names.
const built = globSync('**/*', { cwd: BUILT, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(BUILT, join(entry.parentPath, entry.name)))
assert.deepEqual(built.filter((path) => !packed.files.some((file) => file.path === path)), [], 'npm left these files out')
console.log(`✓ Packed ${packed.files.length} files`)

// In the home folder, because the sandbox hides that from jobs, and users have it there.
await mkdir(join(homedir(), '.cache'), { recursive: true })
await using place = await mkdtempDisposable(join(homedir(), '.cache/studio-package-'))
await writeFile(join(place.path, 'package.json'), '{ "private": true }')
run('npm', ['install', '--no-audit', '--no-fund', '--prefer-offline', join(ROOT, 'build', packed.filename)], place.path)
const program = join(place.path, 'node_modules/.bin/studio')
const env = { ...process.env, STUDIO_HOME: join(place.path, 'home'), STUDIO_APPS: join(place.path, 'apps') }
assert.match(run(program, ['--help'], place.path, env), /^Studio turns an idea into a tested website/)
assert.match(run(program, ['doctor'], place.path, env), /Claude/)
console.log('✓ Installed, and it starts')

const studio = spawn(program, ['--no-open', '--port', '0'], { cwd: place.path, env, stdio: ['ignore', 'pipe', 'inherit'] })
try {
  let address: string | undefined
  for await (const line of createInterface(studio.stdout)) if ((address = /http:\/\/\S+/.exec(line)?.[0])) break
  assert.ok(address, 'Studio printed no address')
  const { origin } = new URL(address)
  const cookie = (await fetch(address)).headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie, 'The address gave no cookie')
  const files = ['/', '/page/main.ts', '/page/style.css', '/vendor/preact.js', '/vendor/proof.js', '/fonts/instrument-sans-latin.woff2']
  for (const path of files) assert.equal((await fetch(origin + path, { headers: { cookie } })).status, 200, path)
  const ended = once(studio, 'exit')
  studio.kill('SIGINT')
  assert.deepEqual(await ended, [0, null])
} finally {
  studio.kill('SIGKILL')
}
console.log('✓ It serves its page and stops')

// A job in the sandbox starts through programs that are files of their own.
const { runConfined } = await import(pathToFileURL(join(place.path, 'node_modules', JSON.parse(run('npm', ['pkg', 'get', 'name'], BUILT)), 'node_modules/@studio/boundary/src/index.js')).href) as typeof import('../packages/boundary/src/index.ts')
const server = createServer((_, response) => response.end('hello')).listen(0, '127.0.0.1')
try {
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const [workingCopy, agentHome, tempDir] = ['work', 'agent', 'temp'].map((name) => join(place.path, name)) as [string, string, string]
  for (const folder of [workingCopy, agentHome, tempDir]) await mkdir(folder)
  const fetchIt = `const { request, Agent } = require('node:http'); const proxy = new URL(process.env.HTTP_PROXY || 'http://127.0.0.1:${port}');
    request({ host: '127.0.0.1', port: ${port}, agent: new Agent() }).on('response', (answer) => answer.pipe(process.stdout)).end(); try { require('node:fs').readFileSync(${JSON.stringify(join(place.path, 'package.json'))}); console.log('readable') } catch { console.log('hidden') }`
  const { code, output } = await runConfined({ workingCopy, agentHome, tempDir, readable: [], hosts: [], localPorts: [port] }, [process.execPath, '-e', fetchIt])
  assert.equal(code, 0, output)
  assert.match(output, /hidden/)
  assert.match(output, /hello/)
} finally {
  server.close()
}
console.log('✓ Its sandbox works')
