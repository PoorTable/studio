import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Step } from '../../agents/test/fake-agent.ts'
import { fakeLaunch } from '../../agents/test/fixture.ts'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { runFit } from '../src/fit.ts'
import { BRIEF, GOOD, MONDAY, sh } from './good-agent.ts'

ownTempFolder()

const summary = (jobs: { name: string; passed: boolean }[]) => jobs.map(({ name, passed }) => `${name} ${passed}`)

test('a good agent passes all three and suits every step', async (t) => {
  const seen: string[] = []
  const r = await runFit('deepseek', fakeLaunch(tempFolder(t), GOOD), undefined, ({ name }) => seen.push(name))
  assert.deepEqual(r.jobs.map(({ name, passed, reason }) => ({ name, passed, reason })), [
    { name: 'write', passed: true, reason: '' }, { name: 'edit', passed: true, reason: '' }, { name: 'run', passed: true, reason: '' },
  ])
  assert.deepEqual(r.suits, ['questions', 'look', 'planning', 'tests', 'building'])
  assert.deepEqual([r.model, r.warnings, r.costUsd], ['deepseek', [], 0.03])
  assert.deepEqual(seen, ['write', 'edit', 'run'])
})

test('one that only says "done" passes none', async (t) => {
  const done: Step[] = [{ say: 'done' }]
  const r = await runFit('deepseek', fakeLaunch(tempFolder(t), { 'brief.json': done, 'src/week.js': done, 'answer.txt': done }))
  assert.deepEqual(summary(r.jobs), ['write false', 'edit false', 'run false'])
  assert.match(r.jobs[0]!.reason, /brief\.json/)
  assert.match(r.jobs[1]!.reason, /src\/week\.js/)
  assert.match(r.jobs[2]!.reason, /answer\.txt/)
  assert.deepEqual(r.suits, [])
  assert.equal(r.costUsd, null)
})

test('a wrong fix, a wrong shape and a guess fail', async (t) => {
  const wrong = await runFit('deepseek', fakeLaunch(tempFolder(t), {
    'brief.json': [sh(`echo '{"name":"x","requirements":["a","b",""]}' > brief.json`)],
    'src/week.js': [sh('echo "export const startOfWeek = (d) => d" > src/week.js')],
    'answer.txt': [sh('echo guess > answer.txt')],
  }))
  assert.deepEqual(summary(wrong.jobs), ['write false', 'edit false', 'run false'])
  assert.match(wrong.jobs[1]!.reason, /test still fails/)
})

test("Studio doesn't follow links or wait on pipes the agent leaves", async (t) => {
  const secret = join(tempFolder(t), 'brief.json')
  writeFileSync(secret, BRIEF)
  const r = await runFit('deepseek', fakeLaunch(tempFolder(t), {
    'brief.json': [sh(`ln -s '${secret}' brief.json`)],
    'src/week.js': [sh('rm src/week.js; mkfifo src/week.js')],
    'answer.txt': [sh('mkdir answer.txt')],
  }))
  assert.deepEqual(summary(r.jobs), ['write false', 'edit false', 'run false'])
  assert.match(r.jobs[0]!.reason, /brief\.json/)
})

test('stops after the first job when the agent is not signed in', async (t) => {
  const signIn: Step[] = [{ needSignIn: true }]
  const r = await runFit('chatgpt', fakeLaunch(tempFolder(t), { 'brief.json': signIn, 'src/week.js': GOOD['src/week.js'], 'answer.txt': GOOD['answer.txt'] }))
  assert.deepEqual(summary(r.jobs), ['write false', 'edit false', 'run false'])
  assert.match(r.jobs[0]!.reason, /studio signin chatgpt/)
  assert.match(r.jobs[1]!.reason, /Not tried/)
})

test('a fix made for the dates in the test only fails', async (t) => {
  const known = `const known = { '2026-12-30': '2026-12-28', '2026-12-28': '2026-12-28', '2027-01-10': '2027-01-04' }
    export const startOfWeek = (date) => new Date(known[date.toISOString().slice(0, 10)] ?? '2026-12-28')`
  const write = `require('node:fs').writeFileSync('src/week.js', ${JSON.stringify(known)})`
  const r = await runFit('deepseek', fakeLaunch(tempFolder(t), { ...GOOD, 'src/week.js': [{ run: [process.execPath, '-e', write] }] }))
  assert.match(r.jobs[1]!.reason, /other dates/)
  assert.deepEqual(r.suits, ['questions', 'look', 'planning'])
})

test('anything changed besides the one file fails, and a key in a file name is hidden', async (t) => {
  const secret = 'sk-12345678'
  const edit = [sh(`echo '${MONDAY}' > src/week.js; echo > test/week.test.js; echo > extra.js; touch "backup-${secret}.txt"`)]
  const r = await runFit('deepseek', fakeLaunch(tempFolder(t), { ...GOOD, 'src/week.js': edit }, { secrets: [secret] }))
  for (const change of [/changed test\/week\.test\.js/, /added extra\.js/, /added backup-\[hidden\]\.txt/]) assert.match(r.jobs[1]!.reason, change)
  assert.doesNotMatch(JSON.stringify(r), /12345678/)
  assert.deepEqual(r.suits, ['questions', 'look', 'planning'])
})
