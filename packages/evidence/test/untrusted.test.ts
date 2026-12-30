import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { writeReports } from '../src/index.ts'
import { amend, commit, example, put, read, result } from './fixture.ts'

const INDEX = 'studio/evidence/index.html'
const T1 = 'studio/evidence/T1/index.html'

const TAGS = new Set('html head meta title style body header main section article h1 h2 h3 h4 p ul ol li a span strong div figure figcaption img video dl dt dd table thead tbody tr th td code footer'.split(' '))
const ATTRIBUTES = new Set('lang charset http-equiv content name class href id src alt width controls preload scope aria-hidden'.split(' '))

/** Fails on any tag or attribute that Studio didn't write itself. */
function onlyOwnMarkup(html: string): void {
  const body = html.replace(/^<!doctype html>/, '').replace(/<style>[^]*?<\/style>/, '')
  const tags = [...body.matchAll(/<\/?([a-z0-9]+)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*>/g)]
  assert.equal(tags.length, body.split('<').length - 1, 'a "<" that starts no plain tag')
  for (const [, tag, attributes] of tags) {
    assert.ok(TAGS.has(tag!), `tag ${tag}`)
    for (const [, name, value] of attributes!.matchAll(/\s+([a-z-]+)(?:="([^"]*)")?/g)) {
      assert.ok(ATTRIBUTES.has(name!), `attribute ${name}`)
      if (name === 'href' || name === 'src') assert.match(value!, /^(\.{1,2}\/|#)/)
    }
  }
}

test('markup in every text field stays text', async (t) => {
  const evil = (field: string) => `"'><img src=x onerror=alert(1)><script>${field}</script>&`
  const { project } = await example(t, ({ brief, plan, results }) => {
    brief.name = evil('name')
    brief.summary = evil('summary')
    const [requirement] = brief.requirements
    requirement!.title = evil('title')
    requirement!.text = evil('words')
    requirement!.criteria[0]!.text = evil('criterion')
    plan.tasks[0]!.title = evil('plan')
    const [first] = results
    first!.title = evil('task')
    first!.module = evil('module')
    first!.criteria[0]!.tests = [evil('test')]
    first!.criteria[0]!.screenshots[0]!.label = evil('label')
    first!.criteria.push({ id: evil('id'), outcome: 'failed', tests: [evil('other')], screenshots: [{ file: evil('file'), width: 390, label: '' }], recording: evil('recording') })
    first!.checks[0] = { check: 'scope', outcome: 'failed', failures: [evil('failure')], ms: 1 }
    first!.builtBy = { model: evil('model'), agentModel: evil('agent'), attempts: 1 }
    first!.hints = [evil('hint')]
  })
  for (const file of await writeReports(project)) onlyOwnMarkup(read(file, ''))
  const page = read(project, T1)
  for (const field of ['words', 'criterion', 'task', 'module', 'test', 'label', 'id', 'other', 'file', 'recording', 'failure', 'model', 'agent', 'hint']) {
    assert.ok(page.includes(`&lt;script&gt;${field}&lt;/script&gt;`), field)
  }
})

test('markup in a damaged file stays text, and so do characters that would reorder the page', async (t) => {
  const { project } = await example(t, ({ brief }) => {
    brief.requirements[0]!.text = 'safe\u202Eevil\u0007'
  })
  put(project, 'studio/evidence/T2/result.json', '{"<script>alert(1)</script>": [')
  for (const file of await writeReports(project)) onlyOwnMarkup(read(file, ''))
  assert.doesNotMatch(read(project, T1), /[\u202E\u0007]/)
  assert.ok(read(project, T1).includes('safe\uFFFDevil\uFFFD'))
})

test('a file name with characters that mean something in an address still points to the file', async (t) => {
  const { project } = await example(t, ({ results }) => {
    results[0]!.criteria[0]!.screenshots[0]!.file = 'shots/a #1?.png'
  })
  put(project, 'studio/evidence/T1/shots/a #1?.png', Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'))
  amend(project)
  await writeReports(project)
  assert.ok(read(project, T1).includes('src="./shots/a%20%231%3F.png"'))
})

test('paths that leave the evidence folder are refused', async (t) => {
  const outside = tempFolder(t)
  put(outside, 'secret.png', 'secret')
  const paths = ['../T2/shots/phone.png', '../../brief.yaml', join(outside, 'secret.png'), 'shots/../../T2/shots/phone.png', 'link.png', 'linked/secret.png', 'javascript:alert(1).png', '//example.com/a.png', 'shots\\..\\..\\x.png', 'result.json', 'shots']
  const { project } = await example(t, ({ results }) => {
    results[0]!.criteria[0]!.screenshots = paths.map((file) => ({ file, width: 390, label: 'x' }))
    results[0]!.criteria[0]!.recording = '../T2/run.webm'
  })
  symlinkSync(join(outside, 'secret.png'), join(project, 'studio/evidence/T1/link.png'))
  symlinkSync(outside, join(project, 'studio/evidence/T1/linked'))
  commit(project)
  await writeReports(project)
  const page = read(project, T1)
  assert.doesNotMatch(page, /<img|<video/)
  onlyOwnMarkup(page)
  assert.equal(page.split('class="problem"').length - 1, paths.length + 1)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
})

test('a brief, plan or result that is a link is not read', async (t) => {
  const outside = tempFolder(t)
  put(outside, 'secret.yaml', 'the-secret-words: [')
  const { project } = await example(t)
  for (const path of ['studio/brief.yaml', 'studio/plan.yaml', 'studio/evidence/T1/result.json']) {
    rmSync(join(project, path))
    symlinkSync(join(outside, 'secret.yaml'), join(project, path))
  }
  for (const file of await writeReports(project)) assert.doesNotMatch(read(file, ''), /the-secret-words/)
  assert.match(read(project, INDEX), /is a link/)
})

test('a file that is far too large is not read', async (t) => {
  const { project } = await example(t)
  put(project, 'studio/brief.yaml', 'x'.repeat(3_000_000))
  await writeReports(project)
  assert.match(read(project, INDEX), /too large/)
})

test('a page is never written through a link', async (t) => {
  const outside = tempFolder(t)
  put(outside, 'keep.html', 'keep')
  const { project } = await example(t)
  symlinkSync(join(outside, 'keep.html'), join(project, INDEX))
  symlinkSync(join(outside, 'keep.html'), join(project, T1))
  await writeReports(project)
  assert.equal(read(outside, 'keep.html'), 'keep')
  assert.match(read(project, INDEX), /<!doctype html>/)
})

test('a linked task folder gets no page and is named', async (t) => {
  const outside = tempFolder(t)
  put(outside, 'result.json', JSON.stringify(result('T1', 'R1.1')))
  const { project } = await example(t)
  rmSync(join(project, 'studio/evidence/T1'), { recursive: true })
  symlinkSync(outside, join(project, 'studio/evidence/T1'))
  const written = await writeReports(project)
  assert.ok(!written.includes(join(project, T1)))
  assert.ok(!existsSync(join(outside, 'index.html')))
  assert.match(read(project, INDEX), /is a link/)
  assert.doesNotMatch(read(project, INDEX), /href="\.\/T1\/|class="verdict passed"/)
})

for (const folder of ['studio', 'studio/evidence']) {
  test(`nothing is written when ${folder} is a link`, async (t) => {
    const outside = tempFolder(t)
    const project = tempFolder(t)
    mkdirSync(join(project, folder, '..'), { recursive: true })
    symlinkSync(outside, join(project, folder))
    await assert.rejects(writeReports(project), /is a link/)
    assert.ok(!existsSync(join(outside, 'index.html')) && !existsSync(join(outside, 'evidence')))
  })
}

test('a folder that is no task is named, not used', async (t) => {
  const { project } = await example(t)
  put(project, 'studio/evidence/<b>old/result.json', '{}')
  const written = await writeReports(project)
  assert.equal(written.length, 3)
  onlyOwnMarkup(read(project, INDEX))
  assert.match(read(project, INDEX), /&lt;b&gt;old/)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
})
