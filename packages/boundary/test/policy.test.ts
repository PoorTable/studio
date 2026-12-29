import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { defaultPrivateRoots, toSandboxConfig, type FullPolicy } from '../src/policy.ts'
import { shellQuote } from '../src/quote.ts'

const policy: FullPolicy = {
  workingCopy: '/Users/a/work', agentHome: '/Users/a/.studio/agents/claude', tempDir: '/tmp/j1',
  readable: ['/Users/a/.nvm'], hosts: ['api.anthropic.com:443'], localPorts: [11434], privateRoots: ['/Users'],
}
type Entry = string | { path: string; literal: true }
const paths = (list: readonly Entry[] = []) => list.map((entry) => (typeof entry === 'string' ? entry : entry.path))

test('only the three job folders are writable', () => {
  assert.deepEqual(paths(toSandboxConfig(policy, 'darwin').filesystem.allowWrite), [policy.workingCopy, policy.agentHome, policy.tempDir])
})

test('git history and the shared temp folder are never writable', () => {
  const denied = (platform: NodeJS.Platform) => paths(toSandboxConfig(policy, platform).filesystem.denyWrite)
  assert.deepEqual(denied('darwin'), ['/Users/a/work/.git', '/tmp/claude', '/private/tmp/claude', '/Users/a/.studio/agents/claude/.studio-boundary', '/tmp/j1/.studio-boundary'])
  assert.deepEqual(denied('linux'), ['/Users/a/work/.git', '/tmp/claude'])
})

test('private folders are closed except what the job needs', () => {
  const { denyRead, allowRead } = toSandboxConfig(policy, 'darwin').filesystem
  assert.deepEqual(paths(denyRead), ['/Users'])
  assert.deepEqual(paths(allowRead), [policy.workingCopy, policy.agentHome, policy.tempDir, '/Users/a/.nvm'])
})

test('Linux jobs can run the two helpers they start through, wherever Studio is installed', () => {
  const [helper, relay] = paths(toSandboxConfig(policy, 'linux').filesystem.allowRead).slice(-2)
  assert.ok(existsSync(join(helper!, 'x64', 'apply-seccomp')), helper)
  assert.ok(existsSync(relay!) && relay!.endsWith('relay.ts'), relay)
})

test('every path is literal, so brackets and stars are not patterns', () => {
  const { denyRead, allowRead, allowWrite, denyWrite } = toSandboxConfig(policy, 'darwin').filesystem
  const entries: Entry[] = [...denyRead, ...(allowRead ?? []), ...allowWrite, ...denyWrite]
  assert.equal(entries.length, 13)
  for (const entry of entries) assert.equal(typeof entry === 'string' ? false : entry.literal, true)
})

test('network is the named hosts and local ports only', () => {
  const { network } = toSandboxConfig(policy, 'darwin')
  assert.deepEqual(network.allowedDomains, ['api.anthropic.com:443', '127.0.0.1:11434'])
  assert.deepEqual(network.allowLocalPorts, [11434])
  assert.notEqual(network.allowLocalBinding, true)
})

test('private roots', () => {
  assert.deepEqual(defaultPrivateRoots('/Users/a', 'darwin'), ['/Users', '/Volumes', '/private/tmp', '/private/var/tmp', '/private/var/folders'])
  assert.deepEqual(defaultPrivateRoots('/home/a', 'linux'), ['/home', '/mnt', '/media', '/tmp', '/var/tmp', '/run/user'])
  assert.deepEqual(defaultPrivateRoots('/root', 'linux'), ['/root', '/mnt', '/media', '/tmp', '/var/tmp', '/run/user'])
})

test('quoting survives spaces, apostrophes and dollar signs', () => {
  const args = ["it's a [test] app", '$HOME', 'a"b', '']
  const out = execFileSync('/bin/sh', ['-c', `printf '%s\\n' ${shellQuote(args)}`], { encoding: 'utf8' })
  assert.deepEqual(out.split('\n').slice(0, -1), args)
})
