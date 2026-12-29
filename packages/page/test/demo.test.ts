import { Brief, Look, Question, TaskEvidence, type Action, type AppState, type Studio } from '@studio/project'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { everyState, usualApps } from '../demo/apps.ts'
import { overall } from '../browser/results.ts'
import { SITE_PAGES } from '../demo/site.ts'
import { demoStudio } from '../demo/studio.ts'

const site = 'http://127.0.0.1:4000'

/** Everything the page would show, in the form that the real Studio promises. */
function checkForm(app: AppState): void {
  if (app.brief) Brief.parse(app.brief)
  if (app.look) Look.parse(app.look.proposal)
  if (app.waiting?.for === 'answer') Question.parse(app.waiting.question)
  for (const { evidence } of app.tasks) if (evidence) TaskEvidence.parse(evidence)
}

/** Resolves as soon as the app is as described. */
function until(studio: Studio, id: string, fits: (app: AppState) => boolean): Promise<AppState> {
  return new Promise((resolve) => {
    const look = () => {
      const app = studio.app(id)
      if (!app || !fits(app)) return
      stop()
      resolve(app)
    }
    const stop = studio.onChange(look)
    look()
  })
}

test('every app in the demo has the form that Studio promises, and its files are there', () => {
  const apps = [...usualApps(site), ...everyState(site)]
  assert.equal(new Set(apps.map(({ id }) => id)).size, apps.length)
  for (const app of apps) {
    checkForm(app)
    for (const { id, evidence } of app.tasks) {
      const files = (evidence?.criteria ?? []).flatMap(({ screenshots, recording }) => [...screenshots.map(({ file }) => file), ...(recording ? [recording] : [])])
      for (const file of files) assert.ok(existsSync(join(app.folder, 'studio', 'evidence', id, file)), `${app.id}: ${id}/${file} is missing`)
    }
    for (const address of [app.preview, ...(app.look?.pages ?? [])]) {
      if (address?.startsWith(site)) assert.ok(new URL(address).pathname in SITE_PAGES, `${app.id}: ${address} doesn't exist`)
    }
  }
})

test('the finished apps in the demo are as proven as they look', () => {
  const [, , plot] = usualApps(site) as [AppState, AppState, AppState]
  const proven = (id: string) => overall(everyState(site).find((app) => app.id === id)!.brief!, everyState(site).find((app) => app.id === id)!.tasks)
  const { all, passed, byHand } = overall(plot.brief!, plot.tasks)
  assert.deepEqual([all, passed, byHand], [4, 3, 1])
  assert.deepEqual([proven('all-proven').passed, proven('part-shown').passed, proven('not-finished').passed], [4, 2, 1])
})

test('the demo covers each thing that an app can wait for', () => {
  const waits = new Set([...usualApps(site), ...everyState(site)].map(({ waiting }) => waiting?.for ?? 'nothing'))
  assert.deepEqual([...waits].sort(), ['answer', 'brief', 'help', 'limit', 'look', 'no-cost', 'nothing', 'problem', 'sign-in'])
})

test('the demo shows each way out of a stuck part, and an app that needs another check', async (t) => {
  const apps = everyState(site)
  const helps = apps.flatMap(({ waiting }) => (waiting?.for === 'help' ? waiting : []))
  assert.ok(helps.some(({ worksAlready }) => worksAlready.length > 0))
  assert.ok(helps.some(({ leaveOut }) => leaveOut?.parts.length) && helps.some(({ leaveOut }) => leaveOut === null))
  assert.ok(apps.some(({ step, changed }) => step === 'done' && changed))
  assert.ok(apps.some(({ step, brief, tasks }) => step === 'done' && overall(brief!, tasks).neverFailed.length > 0))

  const studio = demoStudio({ apps, site, paceMs: 1 })
  t.after(() => studio.close())
  const { task, leaveOut } = apps.find(({ id }) => id === 'stuck')!.waiting as Extract<AppState['waiting'], { for: 'help' }>
  await studio.act('stuck', { do: 'leave-out', task })
  const { brief, tasks, waiting } = studio.app('stuck')!
  assert.deepEqual([waiting, tasks.filter(({ title }) => title === 'Week, side by side' || leaveOut!.parts.includes(title))], [null, []])
  for (const text of leaveOut!.criteria) assert.ok(brief!.outOfScope.includes(text) && !brief!.requirements.some(({ criteria }) => criteria.some((each) => each.text === text)))
  checkForm(studio.app('stuck')!)
  await studio.act('changed', { do: 'check' })
  assert.equal((await until(studio, 'changed', ({ changed, step }) => !changed && step === 'done')).changed, false)
})

test('an idea goes all the way to a finished website', { timeout: 20_000 }, async (t) => {
  const studio = demoStudio({ apps: [], site, paceMs: 1 })
  t.after(() => studio.close())
  const id = await studio.create('A habit tracker for couples')
  const act = (action: Action) => studio.act(id, action)

  for (;;) {
    const { waiting } = await until(studio, id, (app) => app.waiting?.for === 'answer' || app.waiting?.for === 'brief')
    if (waiting?.for === 'brief') break
    await act({ do: 'answer', answer: null })
  }
  await act({ do: 'approve-brief', brief: studio.app(id)!.brief! })
  await until(studio, id, ({ waiting }) => waiting?.for === 'look')
  await act({ do: 'comment-look', text: 'Rounder' })
  await until(studio, id, ({ waiting }) => waiting?.for === 'look')
  await act({ do: 'approve-look', direction: 1 })
  await until(studio, id, ({ waiting }) => waiting?.for === 'help')
  await act({ do: 'help', answer: 'Leave them blank' })
  const app = await until(studio, id, ({ step }) => step === 'done')
  checkForm(app)
  assert.ok(app.tasks.length > 0 && app.tasks.every(({ status }) => status === 'done'))
  assert.equal(app.look!.approved, 1)
})
