import type { PermissionOptionKind, RequestPermissionRequest, ToolCallUpdate } from '@agentclientprotocol/sdk'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decidePermission } from '../src/permissions.ts'

const roots = ['/work/app', '/tmp/j1']
const ask = (toolCall: Partial<ToolCallUpdate>, kinds: PermissionOptionKind[] = ['allow_always', 'allow_once', 'reject_once']): RequestPermissionRequest => ({
  sessionId: 's', toolCall: { toolCallId: 't', ...toolCall }, options: kinds.map((kind) => ({ optionId: kind, name: kind, kind })),
})
const at = (...paths: string[]) => ({ locations: paths.map((path) => ({ path })) })
const chosen = (optionId: string) => ({ outcome: { outcome: 'selected', optionId } })
const cancelled = { outcome: { outcome: 'cancelled' } }

test('allows once rather than always', () => {
  assert.deepEqual(decidePermission(ask(at('/work/app/a.txt')), roots), { response: chosen('allow_once'), refused: null })
  assert.deepEqual(decidePermission(ask(at('/work/app/a.txt'), ['reject_once', 'allow_always']), roots).response, chosen('allow_always'))
})

test('cancels when it cannot allow', () => {
  assert.deepEqual(decidePermission(ask(at('/work/app/a.txt'), ['reject_once']), roots), { response: cancelled, refused: null })
})

test('refuses paths outside, also ones that only look inside', () => {
  for (const path of ['/etc/hosts', '/work/app-other/a.txt', '/work/app/../x', '/work/app/../../etc/hosts']) {
    const { response, refused } = decidePermission(ask(at('/work/app/ok.txt', path)), roots)
    assert.deepEqual(response, chosen('reject_once'), path)
    assert.equal(refused, path)
  }
})

test('refuses with cancel when there is no way to say no', () => {
  assert.deepEqual(decidePermission(ask(at('/etc/hosts'), ['allow_once']), roots), { response: cancelled, refused: '/etc/hosts' })
})

test('looks at the files in a proposed change too', () => {
  const change = { content: [{ type: 'diff' as const, path: '/etc/hosts', newText: 'x' }] }
  assert.equal(decidePermission(ask(change), roots).refused, '/etc/hosts')
})

test('allows a request without paths, because the operating system still limits it', () => {
  assert.deepEqual(decidePermission(ask({ kind: 'execute', title: 'npm test' }), roots), { response: chosen('allow_once'), refused: null })
})
