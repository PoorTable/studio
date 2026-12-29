import { CHECKS, type CheckName, type CheckResult } from '@studio/project'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { goThrough } from '../src/checks/round.ts'
import { checks } from '../src/checks/index.ts'
import { requestFor, repositoryWith } from './check-request.ts'
import { write } from './project.ts'

const steps = (result: (check: CheckName) => string[]) => Object.fromEntries(CHECKS.map((check) => [check, async () => result(check)])) as Record<CheckName, () => Promise<string[]>>

test('the checks run in their order and stop after the first that fails', async () => {
  const ran: string[] = []
  const told: CheckResult[] = []
  const results = await goThrough(steps((check) => { ran.push(check); return check === 'design' ? ['a.css:1 x', 'a.css:1 x'] : [] }), (each) => told.push(each))
  assert.deepEqual(ran, ['scope', 'code', 'modules', 'design'])
  assert.deepEqual(told, results)
  assert.deepEqual(results.map(({ check }) => check), [...CHECKS])
  assert.deepEqual(results.map(({ outcome }) => outcome), ['passed', 'passed', 'passed', 'failed', 'not-run', 'not-run', 'not-run', 'not-run'])
  assert.deepEqual(results.map(({ failures }) => failures), [[], [], [], ['a.css:1 x'], [], [], [], []])
})

test('a check that throws is no result', async () => {
  await assert.rejects(goThrough(steps((check) => { if (check === 'unit') throw new Error('No room left.'); return [] })), /No room left\./)
})

test('a copy without packages, a missing browser and a stop are errors, and never the fault of the work', async (t) => {
  const { copy, base } = repositoryWith(t, { 'src/app/page.tsx': '1' }, () => {})
  await assert.rejects(checks.run(requestFor(t, copy, base)), /has no installed packages/)
  write(copy, { 'node_modules/playwright-core/browsers.json': JSON.stringify({ browsers: [{ name: 'chromium-headless-shell', revision: '1' }] }) })
  for (const call of [checks.run(requestFor(t, copy, base)), checks.confirmFailing(requestFor(t, copy, base))]) await assert.rejects(call, /npx playwright@1\.\d+\.\d+ install chromium-headless-shell/)
  await assert.rejects(checks.run(requestFor(t, copy, base), undefined, AbortSignal.abort(new Error('Stopped.'))), /Stopped\./)
})
