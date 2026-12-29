import assert from 'node:assert/strict'
import { chmodSync, cpSync, existsSync, rmSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { writeReports } from '../src/index.ts'
import { commit, example, git, put, read, result } from './fixture.ts'

const INDEX = 'studio/evidence/index.html'
const T1 = 'studio/evidence/T1/index.html'
const RESULT = 'studio/evidence/T1/result.json'

test('the commit is the last one that changed the result file, whatever the file says', async (t) => {
  const { project, hash } = await example(t)
  put(project, 'README.md', 'later')
  const later = commit(project)
  await writeReports(project)
  assert.ok(read(project, T1).includes(hash.slice(0, 12)))
  assert.ok(!read(project, T1).includes(later.slice(0, 12)))
})

test('a result that was changed after its commit, or never committed, is not proven', async (t) => {
  const { project, hash } = await example(t)
  put(project, RESULT, JSON.stringify(result('T1', 'R1.1')))
  await writeReports(project)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
  assert.match(read(project, T1), /changed since/)
  assert.ok(read(project, T1).includes(hash.slice(0, 12)))

  git(project, 'rm', '-q', '--cached', RESULT)
  git(project, 'commit', '-qm', 'forget')
  rmSync(join(project, '.git'), { recursive: true })
  git(project, 'init', '-q')
  await writeReports(project)
  assert.match(read(project, T1), /not saved in Git/i)
  assert.doesNotMatch(read(project, INDEX), /class="verdict passed"/)
})

test('a repository around the project is not asked', async (t) => {
  const { project } = await example(t)
  const around = tempFolder(t)
  cpSync(join(project, 'studio'), join(around, 'inner/studio'), { recursive: true })
  git(around, 'init', '-q')
  const hash = commit(around)
  const inner = join(around, 'inner')
  await writeReports(inner)
  assert.match(read(inner, T1), /not saved in Git/i)
  assert.ok(!read(inner, T1).includes(hash.slice(0, 12)))
})

test('nothing in the project can make Git run a program', async (t) => {
  const { project } = await example(t)
  const marker = join(tempFolder(t), 'ran')
  const trap = join(project, 'trap.sh')
  put(project, 'trap.sh', `#!/bin/sh\ntouch '${marker}'\nexit 0\n`)
  chmodSync(trap, 0o755)

  // A signed commit makes `log.showSignature` call the program in `gpg.program`.
  const body = git(project, 'cat-file', 'commit', 'HEAD').replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n abc\n -----END PGP SIGNATURE-----\n\n')
  put(project, '.git/signed', `${body}\n`)
  const signed = git(project, 'hash-object', '-t', 'commit', '-w', '.git/signed')
  git(project, 'update-ref', 'HEAD', signed)

  for (const [name, value] of [
    ['core.fsmonitor', trap], ['core.pager', trap], ['pager.log', trap], ['core.hooksPath', project],
    ['log.showSignature', 'true'], ['gpg.program', trap], ['diff.external', trap],
    ['filter.x.clean', trap], ['core.attributesFile', join(project, 'attributes')],
  ] as const) git(project, 'config', name, value)
  put(project, 'attributes', '* filter=x\n')
  setEnv(t, { GIT_PAGER: trap, GIT_EXTERNAL_DIFF: trap, GIT_DIR: '/nowhere' })

  await writeReports(project)
  assert.ok(!existsSync(marker))
  assert.ok(read(project, T1).includes(signed.slice(0, 12)))
})

test('a partial clone fetches nothing to answer', async (t) => {
  const { project } = await example(t)
  const marker = join(tempFolder(t), 'ran')
  git(project, 'config', 'core.repositoryformatversion', '1')
  git(project, 'config', 'extensions.partialclone', 'origin')
  git(project, 'config', 'remote.origin.url', `ext::sh -c touch% ${marker}`)
  git(project, 'config', 'remote.origin.promisor', 'true')
  git(project, 'config', 'protocol.ext.allow', 'always')
  const tree = git(project, 'rev-parse', 'HEAD^{tree}')
  unlinkSync(join(project, '.git/objects', tree.slice(0, 2), tree.slice(2)))
  await writeReports(project)
  assert.ok(!existsSync(marker))
  assert.match(read(project, T1), /not saved in Git|Git couldn/i)
})
