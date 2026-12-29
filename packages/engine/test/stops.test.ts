import assert from 'node:assert/strict'
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Event } from '../src/index.ts'
import { agreeUntil, filesIn, gitIn, isDone, opened, world, type Script } from './fixture.ts'

const JOURNAL = '.studio/journal.jsonl'
const linesOf = (project: string): string[] => (existsSync(join(project, JOURNAL)) ? readFileSync(join(project, JOURNAL), 'utf8').split('\n').slice(0, -1) : [])
const read = (project: string): Event[] => linesOf(project).map((line) => JSON.parse(line))
const broken: Script = ({ write }) => write('src/features/part-1/index.ts', 'BROKEN')
const report = async (project: string) => writeFileSync(join(project, 'studio/evidence/index.html'), '<h1>Proof</h1>')

/** What must never happen twice, because the user did it or it was accepted. */
const ONCE: Event['is'][] = ['created', 'asked', 'answered', 'brief-written', 'brief-approved', 'brief-saved', 'look-proposed', 'look-approved', 'look-applied', 'planned', 'tests-drafted', 'task-done', 'reported']

test('goes on from any point where Studio stopped, and loses nothing that was finished', { timeout: 120_000 }, async (t) => {
  const w = world(t, { scripts: { build: [broken] }, report })
  const project = join(w.root, 'projects/habits')
  const stops: string[] = []
  const seen = new Set<string>()

  /** Copies everything as it is now, unless nothing has changed since the last copy. */
  const stop = () => {
    const branch = join(project, '.git/refs/heads/main')
    const lines = linesOf(project).length
    const key = `${lines} ${existsSync(branch) && readFileSync(branch, 'utf8')} ${filesIn(join(project, '.git/refs/studio')).length} ${existsSync(join(project, 'node_modules'))}`
    if (lines === 0 || seen.has(key)) return
    seen.add(key)
    const folder = join(w.root, 'stops', `${stops.length}`)
    // Previews start beside the steps, and a folder that changes can't be copied. A leftover one is added below.
    const isStill = (path: string) => !/\/home\/work\/habits\/(?!packages)/.test(path)
    for (const name of ['home', 'projects']) cpSync(join(w.root, name), join(folder, name), { recursive: true, verbatimSymlinks: true, filter: isStill })
    writeFileSync(join(folder, 'home/apps.json'), JSON.stringify([join(folder, 'projects/habits')]))
    stops.push(folder)
  }
  w.options.now = () => (stop(), new Date()) // Called right before each line is written.
  const studio = await opened(w)
  studio.onChange(stop) // And this right after.
  const id = await studio.create('habits')
  await agreeUntil(studio, id, isDone)
  await studio.close()
  const complete = read(project)
  for (const is of ONCE) assert.equal(complete.filter((event) => event.is === is).length, 1, is)

  // Lines that are written together can still be cut apart by a stop.
  const lengths = new Set(stops.map((folder) => linesOf(join(folder, 'projects/habits')).length))
  for (let length = 1; length < complete.length; length++) {
    if (lengths.has(length)) continue
    const later = stops.find((folder) => linesOf(join(folder, 'projects/habits')).length > length)!
    const folder = join(w.root, 'stops', `${stops.length}`)
    cpSync(later, folder, { recursive: true, verbatimSymlinks: true })
    writeFileSync(join(folder, 'projects/habits', JOURNAL), `${linesOf(join(later, 'projects/habits')).slice(0, length).join('\n')}\n`)
    writeFileSync(join(folder, 'home/apps.json'), JSON.stringify([join(folder, 'projects/habits')]))
    stops.push(folder)
  }
  assert.ok(stops.length > complete.length, `${stops.length} stops for ${complete.length} events`)
  t.diagnostic(`${stops.length} stops`)

  const waiting = [...stops.entries()]
  const goOn = async () => {
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [number, folder] = next
      const own = join(folder, 'projects/habits')
      const before = read(own)
      if (number % 2 === 0) appendFileSync(join(own, JOURNAL), '{"is":"task-done","task":"T1","evid') // Cut off while it was written.
      mkdirSync(join(folder, 'home/work/habits/job-1/.git'), { recursive: true })
      const again = await opened(world(t, { home: join(folder, 'home'), projects: join(folder, 'projects'), report }))
      const state = await agreeUntil(again, id, isDone)
      await again.close()
      const after = read(own)
      const at = `after ${before.length} events, the last was ${before.at(-1)!.is}`
      assert.deepEqual(after.slice(0, before.length), before, at)
      for (const is of ONCE) assert.equal(after.filter((event) => event.is === is).length, 1, `${is}, ${at}`)
      const log: string = gitIn(own, 'log', '--reverse', '--format=%s')
      assert.deepEqual(log.split('\n'), ['Start with the starter project', 'Approve the brief', 'Use the look “Calm”', 'Plan T1', 'T1: Build part 1', 'Write the reports'], at)
      assert.equal(gitIn(own, 'status', '--porcelain'), '', at)
      assert.equal(state.tasks[0]!.evidence!.criteria[0]!.outcome, 'passed', at)
      assert.deepEqual(filesIn(join(folder, 'home/work/habits')).filter((path) => !path.includes('/')), ['packages'], at)
    }
  }
  await Promise.all(Array.from({ length: 4 }, goOn))
})
