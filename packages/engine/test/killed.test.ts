import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { tempFolder } from '../../boundary/test/helpers.ts'
import type { Event } from '../src/index.ts'
import { gitIn } from './fixture.ts'

// `stops.test.ts` stops between the lines of the journal. This one kills the program itself, at any moment in between.
test('goes on after `kill -9` again and again, and loses nothing that was accepted', { timeout: 240_000 }, async (t) => {
  const root = tempFolder(t)
  const project = join(root, 'projects/habits')
  const journal = join(project, '.studio/journal.jsonl')
  mkdirSync(join(root, 'temp'))
  /** Whole lines only: the last one may have been cut off. */
  const lines = () => (existsSync(journal) ? readFileSync(journal, 'utf8').split('\n').slice(0, -1) : [])
  const read = (some = lines()): Event[] => some.map((line) => JSON.parse(line))

  let kills = 0
  for (let isOver = false; !isOver;) {
    const before = lines()
    const studio = spawn(process.execPath, [join(import.meta.dirname, 'killed-studio.ts'), root], { env: { ...process.env, TMPDIR: join(root, 'temp') }, stdio: ['ignore', 'ignore', 'pipe'] })
    t.after(() => studio.kill('SIGKILL'))
    let errors = ''
    studio.stderr.setEncoding('utf8').on('data', (text: string) => { errors += text })
    const ended = new Promise<number | null>((done) => studio.on('exit', done))
    const running = () => studio.exitCode === null && studio.signalCode === null
    // One line further each time, so that it gets to the end, and then a moment that is different each time.
    while (running() && lines().length <= before.length) await wait(1)
    // A job that was cut off starts anew, so it gets longer each time.
    const all = read()
    const repeated = all.length - 1 - all.findLastIndex(({ is }) => is !== 'started')
    await wait((kills * 7) % 45 + repeated * 30)
    studio.kill('SIGKILL')
    const code = await ended
    assert.ok(code === null || code === 0, errors)
    isOver = code === 0
    if (!isOver) kills++
    assert.deepEqual(lines().slice(0, before.length), before)
    const accepted = read().findLast((event) => event.is === 'moved')
    if (accepted?.is === 'moved') gitIn(project, 'merge-base', '--is-ancestor', accepted.commit, 'main') // Throws when it isn't.
    assert.ok(kills < 200, JSON.stringify(read().slice(-3)))
  }
  t.diagnostic(`killed ${kills} times`)
  assert.ok(kills > 10)
  assert.deepEqual(read().filter(({ is }) => is === 'held' || is === 'work-refused' || is === 'adopted'), [])
  assert.deepEqual(read().flatMap((event) => (event.is === 'task-done' ? event.task : [])), ['T1', 'T2'])
  assert.deepEqual((gitIn(project, 'log', '--reverse', '--format=%s') as string).split('\n'), ['Start with the starter project', 'Approve the brief', 'Use the look “Calm”', 'Plan T1 to T2', 'T1: Build part 1', 'T2: Build part 2', 'Write the reports'])
  assert.equal(gitIn(project, 'status', '--porcelain'), '')
})
