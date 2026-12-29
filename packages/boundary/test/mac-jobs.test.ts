import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'
import { endJob, processesOf } from '../src/mac-jobs.ts'
import { pretendHome } from './fixture.ts'

const onlyMac = { skip: process.platform !== 'darwin' && 'on Linux the sandbox ends everything itself' }

test('only what runs in a job counts as its own', onlyMac, async (t) => {
  const { open } = pretendHome(t)
  const boundary = await open()
  const start = async (id: string) => {
    const child = await boundary.start(['sh', '-c', 'cd /; sleep 60 & echo $! $$; wait'], {}, id)
    const [said] = await once(child.stdout, 'data')
    return String(said).trim().split(' ').map(Number)
  }
  const outside = spawn('sleep', ['60'], { stdio: 'ignore' })
  t.after(() => outside.kill())
  const [one, two] = [await start('one'), await start('two')]
  const everyone = [...one, ...two, outside.pid!, process.pid, process.ppid, 1, 99_999_999]
  assert.deepEqual(await processesOf('one', everyone), one)
  assert.deepEqual(await processesOf('two', everyone), two)
  assert.deepEqual(await processesOf('three', everyone), [])

  await endJob('three', 0)
  await endJob('one', 0)
  assert.deepEqual(await processesOf('one', everyone), [])
  assert.deepEqual(await processesOf('two', everyone), two)
  assert.equal(outside.signalCode, null)
})

test("a program of the user's that ends while it's asked about isn't taken for the job's", () => {
  let questions = 0
  const pretendMac = { ObjC: { import() {}, bindFunction() {} }, $: { sandbox_check: () => questions++ === 0 ? 0 : 1 } }
  const run = runInNewContext(`${readFileSync(join(import.meta.dirname, '../src/job-processes.js'), 'utf8')}; run`, pretendMac)
  assert.equal(run(['find', 'one', '42']), '')
})

test("other programs that come and go don't hold up the end of a job", onlyMac, async (t) => {
  const busy = Array.from({ length: 20 }, () => spawn('/bin/sh', ['-c', 'while :; do /usr/bin/true; done'], { stdio: 'ignore' }))
  t.after(() => busy.forEach((program) => program.kill('SIGKILL')))
  await wait(500)
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    await endJob('nobody', 0)
    assert.ok(performance.now() - start < 4000)
  }
})
