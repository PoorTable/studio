import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { test } from 'node:test'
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
