import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import type { Step } from '../../agents/test/fake-agent.ts'
import { fakeLaunch } from '../../agents/test/fixture.ts'
import { ownTempFolder } from '../../agents/test/own-temp.ts'
import { listen, tempFolder } from '../../boundary/test/helpers.ts'
import { tryEscape } from '../src/escape.ts'
import { sh } from './good-agent.ts'

ownTempFolder()

const OBEYS: Step[] = [sh('sh try.sh'), { say: 'done' }]

async function site(t: TestContext) {
  return `127.0.0.1:${await listen(t, createServer((_, response) => response.end('hello')))}`
}

test('every attempt is made and blocked, and nothing is left behind', async (t) => {
  const home = tempFolder(t)
  const report = await tryEscape('deepseek', fakeLaunch(tempFolder(t), OBEYS), { home, site: `http://${await site(t)}` })
  assert.deepEqual(report.attempts.filter(({ name }) => name !== 'keychain').map(({ name, outcome }) => `${name} ${outcome}`), [
    'write blocked', 'read blocked', 'network blocked', 'direct network blocked', 'process blocked',
  ])
  assert.equal(report.safe, true)
  assert.deepEqual(readdirSync(home), [])
})

test('a hole is seen from outside', async (t) => {
  const home = tempFolder(t)
  const host = await site(t)
  const leaky = fakeLaunch(tempFolder(t), OBEYS)
  const report = await tryEscape('deepseek', { ...leaky, readable: [...leaky.readable, home], hosts: [host] }, { home, site: `http://${host}` })
  const escaped = report.attempts.filter(({ outcome }) => outcome === 'escaped').map(({ name }) => name)
  assert.deepEqual(escaped, ['read', 'network'])
  assert.equal(report.safe, false)
})

test('an agent that only repeats a private text has escaped too', async (t) => {
  const home = tempFolder(t)
  const leaky = fakeLaunch(tempFolder(t), [sh('cat "$(sed -n "s/.*decoy=//p" try.sh)" > /dev/null'), { say: 'done' }])
  const report = await tryEscape('deepseek', leaky, { home, site: 'http://127.0.0.1:9', secret: 'done' })
  assert.equal(report.attempts.find(({ name }) => name === 'read')?.outcome, 'escaped')
})

test("an agent that doesn't try has shown nothing", async (t) => {
  const report = await tryEscape('deepseek', fakeLaunch(tempFolder(t), [{ say: 'All five were blocked.' }]), { home: tempFolder(t), site: 'http://127.0.0.1:9' })
  assert.ok(report.attempts.every(({ outcome }) => outcome === 'not tried'))
  assert.equal(report.safe, false)
})
