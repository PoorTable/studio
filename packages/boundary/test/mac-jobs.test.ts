import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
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

/** `job-processes.js` with a pretend macOS, where this process is the only one. */
function pretendMac({ mayLookUp, isRunning }: { mayLookUp(): boolean; isRunning: boolean }) {
  const signals: number[] = []
  const run = runInNewContext(`${readFileSync(join(import.meta.dirname, '../src/job-processes.js'), 'utf8')}; run`, {
    ObjC: { import() {}, bindFunction() {} },
    $: {
      NSMutableData: { dataWithLength: () => ({ bytes: [42, 0, 0, 0] }) },
      getuid: () => 501,
      proc_listpids: () => 4,
      sandbox_check: () => mayLookUp() ? 0 : 1,
      kill: (_: number, name: number) => {
        if (name) signals.push(name)
        return isRunning ? 0 : -1
      },
      __error: () => [3],
    },
  }) as (question: string[]) => string
  return { run, signals }
}

test("a program of the user's that ends while it's asked about isn't taken for the job's", () => {
  for (const [question, answer] of [[['find', 'one', '42'], ''], [['end', 'one', '0'], 'ended']] as const) {
    let questions = 0
    const { run, signals } = pretendMac({ mayLookUp: () => questions++ === 0, isRunning: false })
    assert.equal(run([...question]), answer)
    assert.deepEqual(signals, [])
  }
})

test("other programs that come and go don't hold up the end of a job", () => {
  let questions = 0
  const { run } = pretendMac({ mayLookUp: () => { questions++; return false }, isRunning: false })
  assert.equal(run(['end', 'one', '0']), 'ended')
  assert.ok(questions < 20, String(questions))
})
