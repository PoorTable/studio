// The user works in the same folder and on the same branch as Studio. Whatever they do there while a step runs has to survive.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import type { AppState } from '@studio/project'
import { agreeUntil, gitIn, isDone, isWaitingFor, opened, until, world, type World } from './fixture.ts'

const projectOf = (w: World) => join(w.root, 'projects/habits')
const byUser = (folder: string, ...args: string[]) => gitIn(folder, '-c', 'user.name=me', '-c', 'user.email=me@x', ...args)
const titles = (folder: string) => gitIn(folder, 'log', '--format=%s').split('\n')
const problemIn = ({ waiting }: AppState) => (waiting?.for === 'problem' ? waiting.detail : '')
const report = async (project: string) => writeFileSync(join(project, 'studio/evidence/index.html'), '<h1>Proof</h1>')

/**
 * Lets the user act in the last moment of a step: its commit exists already, and isn't in the journal yet.
 * The clock is asked right before each line is written.
 */
function atTheEndOf(w: World, draft: string, act: (folder: string) => void) {
  const state = { acted: false }
  w.options.now = () => {
    if (!state.acted && existsSync(join(projectOf(w), '.git/refs/studio', draft))) {
      state.acted = true
      act(projectOf(w))
    }
    return new Date()
  }
  return state
}

const commitNotes = (folder: string) => {
  writeFileSync(join(folder, 'notes.txt'), 'mine\n')
  byUser(folder, 'add', 'notes.txt')
  byUser(folder, 'commit', '-qm', 'My notes')
}

describe('a commit that the user makes while Studio', { concurrency: 4 }, () => {
  for (const [name, draft] of Object.entries({
    'saves the brief': 'brief', 'puts the look into the project': 'look', 'saves the plan': 'plan', 'saves a part': 'T1/evidence', 'writes the reports': 'report',
  })) {
    test(`${name} stays, with the work on top`, async (t) => {
      const w = world(t, { report })
      const state = atTheEndOf(w, draft, commitNotes)
      const studio = await opened(w)
      const id = await studio.create('habits')
      await agreeUntil(studio, id, isDone)
      const folder = projectOf(w)
      const log = titles(folder)
      assert.ok(state.acted)
      for (const title of ['My notes', 'Approve the brief', 'Use the look “Calm”', 'Plan T1', 'T1: Build part 1', 'Write the reports']) assert.ok(log.includes(title), `${title}: ${log.join(', ')}`)
      assert.equal(readFileSync(join(folder, 'notes.txt'), 'utf8'), 'mine\n')
      assert.match(readFileSync(join(folder, 'src/features/part-1/index.ts'), 'utf8'), /works R1\.1/)
      assert.equal(gitIn(folder, 'status', '--porcelain'), '')
      const checked = w.blueprint.seen.requests.at(-1)!.base
      if (['T1/evidence', 'report'].includes(draft)) assert.ok(gitIn(folder, 'ls-tree', '--name-only', checked).includes('notes.txt'), 'both together were checked')
    })
  }

  test('checks what the user changed before stays as well, and is checked too', async (t) => {
    const w = world(t)
    const now = [['T1/evidence', 'first.txt'], ['adopted', 'second.txt']] as const
    let done = 0
    w.options.now = () => {
      const [draft, file] = now[done] ?? []
      if (draft && existsSync(join(projectOf(w), '.git/refs/studio', draft))) {
        done++
        writeFileSync(join(projectOf(w), file!), 'mine\n')
        byUser(projectOf(w), 'add', file!)
        byUser(projectOf(w), 'commit', '-qm', `Add ${file}`)
      }
      return new Date()
    }
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    const folder = projectOf(w)
    assert.deepEqual([done, readFileSync(join(folder, 'first.txt'), 'utf8'), readFileSync(join(folder, 'second.txt'), 'utf8')], [2, 'mine\n', 'mine\n'])
    for (const title of ['Add first.txt', 'Add second.txt', 'T1: Build part 1']) assert.ok(titles(folder).includes(title), title)
    assert.ok(gitIn(folder, 'ls-tree', '--name-only', w.blueprint.seen.requests.at(-1)!.base).includes('second.txt'), 'both were checked')
  })

  test('works on the same file stops Studio with a way to bring both together', async (t) => {
    const w = world(t)
    const file = 'studio/design/tokens.json'
    atTheEndOf(w, 'look', (folder) => {
      mkdirSync(join(folder, 'studio/design'), { recursive: true })
      writeFileSync(join(folder, file), '{"mine":1}')
      byUser(folder, 'add', file)
      byUser(folder, 'commit', '-qm', 'My tokens')
    })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const folder = projectOf(w)
    const detail = problemIn(await agreeUntil(studio, id, (each) => isDone(each) || isWaitingFor('problem')(each)))
    assert.match(detail, /studio\/design\/tokens\.json[^]*git merge [0-9a-f]{10}/)
    assert.equal(readFileSync(join(folder, file), 'utf8'), '{"mine":1}')
    byUser(folder, 'merge', '-q', '-X', 'ours', '-m', 'Both', /git merge ([0-9a-f]+)/.exec(detail)![1]!)
    await studio.act(id, { do: 'continue' })
    await agreeUntil(studio, id, isDone)
    assert.equal(readFileSync(join(folder, file), 'utf8'), '{"mine":1}')
    for (const title of ['My tokens', 'Use the look “Calm”', 'T1: Build part 1']) assert.ok(titles(folder).includes(title), title)
  })

  test('works is left alone on another branch, and Studio says where its own work is', async (t) => {
    const w = world(t)
    let other = ''
    atTheEndOf(w, 'T1/evidence', (folder) => {
      byUser(folder, 'switch', '-q', '-c', 'idea', 'HEAD~2')
      commitNotes(folder)
      other = gitIn(folder, 'rev-parse', 'HEAD')
    })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const folder = projectOf(w)
    assert.match(problemIn(await agreeUntil(studio, id, (each) => isDone(each) || isWaitingFor('problem')(each))), /“main”[^]*git switch main/)
    assert.deepEqual([gitIn(folder, 'rev-parse', 'HEAD'), gitIn(folder, 'status', '--porcelain')], [other, ''])
    byUser(folder, 'switch', '-q', 'main')
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.equal(gitIn(folder, 'rev-parse', 'idea'), other)
  })

  test('works without a branch stops Studio, because no branch would hold what it adds', async (t) => {
    const w = world(t)
    atTheEndOf(w, 'T1/evidence', (folder) => {
      byUser(folder, 'switch', '-q', '--detach')
      commitNotes(folder)
    })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const folder = projectOf(w)
    assert.match(problemIn(await agreeUntil(studio, id, (each) => isDone(each) || isWaitingFor('problem')(each))), /git switch -c/)
    byUser(folder, 'switch', '-q', '-c', 'my-work')
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.equal(gitIn(folder, 'branch', '--show-current'), 'my-work')
    assert.ok(titles(folder).includes('My notes') && titles(folder).includes('T1: Build part 1'))
  })

  test('is in the middle of a merge waits until the merge is finished', async (t) => {
    const w = world(t)
    atTheEndOf(w, 'T1/evidence', (folder) => {
      byUser(folder, 'switch', '-q', '-c', 'idea')
      commitNotes(folder)
      byUser(folder, 'switch', '-q', 'main')
      byUser(folder, 'merge', '-q', '--no-ff', '--no-commit', 'idea')
    })
    const studio = await opened(w)
    const id = await studio.create('habits')
    const folder = projectOf(w)
    assert.match(problemIn(await agreeUntil(studio, id, (each) => isDone(each) || isWaitingFor('problem')(each))), /in the middle of a merge/)
    assert.equal(gitIn(folder, 'diff', '--cached', '--name-only'), 'notes.txt')
    byUser(folder, 'commit', '-qm', 'Both')
    await studio.act(id, { do: 'continue' })
    await until(studio, id, isDone)
    assert.ok(titles(folder).includes('Both') && titles(folder).includes('T1: Build part 1'))
  })

  test('works is there once, also when Studio stopped after moving the branch and before writing it down', async (t) => {
    const w = world(t)
    atTheEndOf(w, 'T1/evidence', commitNotes)
    const studio = await opened(w)
    const id = await studio.create('habits')
    await agreeUntil(studio, id, isDone)
    await studio.close()
    const [folder, journal] = [projectOf(w), join(projectOf(w), '.studio/journal.jsonl')]
    const lines = readFileSync(journal, 'utf8').trim().split('\n')
    const cut = lines.findIndex((line) => JSON.parse(line).is === 'task-done') + 1
    const next = JSON.parse(lines[cut]!)
    assert.equal(next.is, 'adopted')
    gitIn(folder, 'reset', '-q', '--hard', next.commit)
    writeFileSync(journal, `${lines.slice(0, cut).join('\n')}\n`)
    const again = await opened(w)
    await until(again, id, isDone)
    assert.deepEqual(titles(folder).filter((line) => /^(My notes|T1)/.test(line)), ['T1: Build part 1', 'My notes'])
  })
})

test('edits that the user has not saved in Git survive a step, also in a file that the step changes', async (t) => {
  const w = world(t)
  atTheEndOf(w, 'look', (folder) => {
    writeFileSync(join(folder, 'src/ui/index.ts'), 'export const Button = "mine"\n')
    writeFileSync(join(folder, 'studio/brief.yaml'), '# mine\n')
    writeFileSync(join(folder, 'package.json'), '{"mine":1}')
    gitIn(folder, 'add', 'package.json') // Prepared, and then changed again.
    writeFileSync(join(folder, 'package.json'), '{"mine":2}')
  })
  const studio = await opened(w)
  const id = await studio.create('habits')
  const folder = projectOf(w)
  const detail = problemIn(await agreeUntil(studio, id, (each) => isDone(each) || isWaitingFor('problem')(each)))
  assert.match(detail, /studio\/brief\.yaml/)
  assert.equal(readFileSync(join(folder, 'studio/brief.yaml'), 'utf8'), '# mine\n')
  gitIn(folder, 'checkout', '-q', '--', 'studio/brief.yaml')
  await studio.act(id, { do: 'continue' })
  await agreeUntil(studio, id, isDone)
  assert.deepEqual([readFileSync(join(folder, 'src/ui/index.ts'), 'utf8'), readFileSync(join(folder, 'package.json'), 'utf8')], ['export const Button = "mine"\n', '{"mine":2}'])
})
