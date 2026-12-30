import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { TaskState } from '@studio/project'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { appState, fakeStudio, openPage } from './fixture.ts'

const listed = ['week.png', 'sub/phone.png', 'link.png', 'linked/week.png', 'missing.png', '../T2/other.png', '/etc/passwd', 'page.html', 'drawing.svg', 'folder.png']

function project(t: TestContext) {
  const folder = tempFolder(t)
  const evidence = join(folder, 'studio/evidence/T1')
  mkdirSync(join(evidence, 'sub'), { recursive: true })
  mkdirSync(join(evidence, 'folder.png'))
  mkdirSync(join(folder, 'studio/evidence/T2'))
  for (const name of ['week.png', 'sub/phone.png', 'secret.png', 'page.html', 'drawing.svg', '../T2/other.png']) writeFileSync(join(evidence, name), `picture ${name}`)
  writeFileSync(join(evidence, 'run.webm'), '0123456789')
  symlinkSync(join(evidence, 'secret.png'), join(evidence, 'link.png'))
  symlinkSync(evidence, join(evidence, 'linked'))
  const task: TaskState = {
    id: 'T1', title: 'Week', status: 'done', attempt: 1, model: 'claude', checks: [],
    evidence: {
      task: 'T1', title: 'Week', module: 'week', checks: [], builtBy: { model: 'claude', agentModel: null, attempts: 1 }, costUsd: null, hints: [], finishedAt: '2026-12-29T10:00:00Z',
      criteria: [{ id: 'R1.1', outcome: 'passed', tests: ['a'], recording: 'run.webm', screenshots: listed.map((file) => ({ file, width: 1280, label: 'Week' })) }],
    },
  }
  return fakeStudio([appState({ folder, tasks: [task] })])
}

const at = (file: string, task = 'T1', app = 'twosome') => `/evidence/${app}/${task}/${encodeURIComponent(file)}`

test('serves the screenshots that the evidence lists, as pictures', async (t) => {
  const { get } = await openPage(t, project(t))
  const picture = await get(at('week.png'))
  assert.deepEqual([picture.status, picture.headers['content-type'], picture.text], [200, 'image/png', 'picture week.png'])
  assert.equal((await get(at('sub/phone.png'))).text, 'picture sub/phone.png')
})

test('refuses files that aren\'t listed, links, other folders and anything that isn\'t a picture or recording', async (t) => {
  const { get } = await openPage(t, project(t))
  for (const file of ['secret.png', 'link.png', 'linked/week.png', 'missing.png', '../T2/other.png', '/etc/passwd', 'page.html', 'drawing.svg', 'folder.png', '../../../package.json', 'week.png\0']) {
    assert.equal((await get(at(file))).status, 404, file)
  }
  for (const path of [at('week.png', 'T9'), at('week.png', '..'), at('week.png', 'T1', 'other'), '/evidence/twosome/T1/sub/phone.png', '/evidence/twosome/T1/../T1/week.png', '/evidence/twosome/T1/%', '/evidence/twosome']) {
    const { status } = await get(path)
    assert.ok(status === 404 || status === 400, `${path} gave ${status}`)
  }
})

test('sends parts of a recording, which some browsers insist on', async (t) => {
  const { get } = await openPage(t, project(t))
  const whole = await get(at('run.webm'))
  assert.deepEqual([whole.status, whole.headers['content-type'], whole.headers['accept-ranges'], whole.text], [200, 'video/webm', 'bytes', '0123456789'])
  for (const [range, contentRange, text] of [['bytes=0-1', 'bytes 0-1/10', '01'], ['bytes=7-', 'bytes 7-9/10', '789'], ['bytes=-2', 'bytes 8-9/10', '89'], ['bytes=5-99', 'bytes 5-9/10', '56789']]) {
    const part = await get(at('run.webm'), { range })
    assert.deepEqual([part.status, part.headers['content-range'], part.text], [206, contentRange, text])
  }
  assert.equal((await get(at('run.webm'), { range: 'bytes=10-' })).status, 416)
})
