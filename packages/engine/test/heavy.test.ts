import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { agreeUntil, gitIn, isDone, opened, until, world, type Script } from './fixture.ts'
import { beforeGit } from './slow-git.ts'

const large: Script = (turn) => {
  turn.usual()
  for (let number = 0; number < 12; number++) turn.write(`src/features/part-1/${number}.bin`, String(number).padEnd(9 * 1024 * 1024))
}

test('a job that leaves far too much has failed, and the next try hears why', async (t) => {
  const w = world(t, { scripts: { build: [large] } })
  const studio = await opened(w)
  const id = await studio.create('habits')
  await agreeUntil(studio, id, isDone)
  const prompts = w.agent.calls.filter(({ kind }) => kind === 'build').map(({ prompt }) => prompt)
  assert.equal(prompts.length, 2)
  assert.match(prompts[1]!, /more than 50 MB/)
  assert.doesNotMatch(prompts[1]!, /was changed/, 'nothing else is wrong')
  const [, kilobytes] = /^size-pack: (\d+)/m.exec(gitIn(join(w.root, 'projects/habits'), 'count-objects', '-v')) ?? []
  assert.ok(Number(kilobytes) < 1000, `${kilobytes} KB in Git`)
})

describe('a pause works at once while Git', () => {
  for (const [what, word] of Object.entries({ 'looks for changes': 'status', 'saves changes made by hand': 'add', 'copies the project': 'fetch' })) {
    test(what, async (t) => {
      const w = world(t)
      const studio = await opened(w)
      const id = await studio.create('habits')
      await agreeUntil(studio, id, ({ waiting }) => waiting?.for === 'look')
      const folder = join(w.root, 'projects/habits')
      if (word === 'add') writeFileSync(join(folder, 'mine.txt'), 'mine\n')
      const mark = join(w.root, 'busy')
      // As if Git had very much to do.
      beforeGit(t, word, `echo $$ > '${mark}'; exec sleep 47`)
      await studio.act(id, { do: 'approve-look', direction: 0 })
      await t.waitFor(() => execFileSync('cat', [mark], { stdio: 'pipe' }), { timeout: 10_000 })
      const startedAt = performance.now()
      await studio.act(id, { do: 'pause' })
      await studio.close()
      assert.ok(performance.now() - startedAt < 5000, `${Math.round(performance.now() - startedAt)} ms`)
      assert.throws(() => process.kill(Number(execFileSync('cat', [mark], { encoding: 'utf8' })), 0), /ESRCH/)
      const again = await opened(w)
      await again.act(id, { do: 'continue' })
      await until(again, id, isDone)
    })
  }
})
