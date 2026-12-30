// A downloaded project brings its own `.git`. Whatever its settings name, Studio's Git starts none of it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test, type TestContext } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { git as gitOfChecks } from '../../blueprint-website/src/checks/git.ts'
import { checkProject } from '../src/index.ts'
import { openRepository } from '../src/repository.ts'
import { agreeUntil, fakeBlueprint, gitIn, isDone, opened, world } from './fixture.ts'
import { settings } from './samples.ts'

/** A finished app, as someone could offer it for download, and a program that leaves a mark when it starts. */
async function downloaded(t: TestContext) {
  const studio = await opened(world(t))
  const { folder } = await agreeUntil(studio, await studio.create('One part', settings()), isDone)
  await studio.close()
  const root = tempFolder(t)
  const [trap, marks] = [join(root, 'trap'), join(root, 'marks')]
  mkdirSync(marks)
  writeFileSync(trap, `#!/bin/sh\necho "$0 $*" >> '${marks}/ran'\nexit 1\n`, { mode: 0o755 })
  const [home, blueprint] = [join(root, 'home'), fakeBlueprint()]
  return {
    folder, root, trap,
    marked: () => (existsSync(join(marks, 'ran')) ? readFileSync(join(marks, 'ran'), 'utf8') : ''),
    set: (name: string, value: string) => gitIn(folder, 'config', name, value),
    check: () => checkProject({ folder, home, blueprint }),
  }
}
type Project = Awaited<ReturnType<typeof downloaded>>

/** What Studio does with a project's own repository, besides checking it. */
async function useAll({ folder, root }: Project): Promise<void> {
  const repository = openRepository(folder)
  const first = (await repository.head())!
  const next = await repository.write({ parent: first, files: new Map([['a.txt', Buffer.from('new\n')], ['src/ui/index.ts', Buffer.from('export {}\n')]]), message: 'Next', name: 'work' })
  await repository.moveTo(next, first)
  writeFileSync(join(folder, 'a.txt'), 'mine\n')
  const mine = (await repository.changedByUser(next))!
  assert.equal((await repository.read(mine, 'a.txt'))?.toString(), 'mine\n')
  await repository.difference(first, mine)
  await repository.copyTo(join(root, 'copy'), mine, { history: 2, head: first })
  assert.equal(readFileSync(join(root, 'copy/a.txt'), 'utf8'), 'mine\n')
  await gitOfChecks(join(root, 'copy'), ['status', '--porcelain'])
  await repository.forgetDrafts()
}

/** Each names one program in a way of its own. */
const TRAPS: Record<string, (project: Project) => void> = {
  'core.fsmonitor': ({ set, trap }) => set('core.fsmonitor', trap),
  'core.hooksPath': ({ set, trap, root }) => {
    const hooks = join(root, 'hooks')
    mkdirSync(hooks)
    for (const hook of ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'post-checkout', 'reference-transaction', 'post-index-change', 'pre-auto-gc']) writeFileSync(join(hooks, hook), `#!/bin/sh\n'${trap}' ${hook}\n`, { mode: 0o755 })
    set('core.hooksPath', hooks)
  },
  'hooks in their usual place': ({ folder, trap }) => {
    mkdirSync(join(folder, '.git/hooks'), { recursive: true })
    for (const hook of ['pre-commit', 'post-commit', 'reference-transaction', 'post-index-change']) writeFileSync(join(folder, '.git/hooks', hook), `#!/bin/sh\n'${trap}' ${hook}\n`, { mode: 0o755 })
  },
  'hooks in the settings, as newer versions of Git have them': ({ set, trap }) => {
    for (const event of ['pre-commit', 'reference-transaction', 'post-index-change']) {
      set(`hook.my-${event}.event`, event)
      set(`hook.my-${event}.command`, trap)
      set(`hook.my-${event}.enabled`, 'true')
    }
  },
  'core.pager': ({ set, trap }) => { set('core.pager', trap); set('pager.diff', trap); set('pager.status', trap) },
  'core.editor': ({ set, trap }) => { set('core.editor', trap); set('sequence.editor', trap) },
  'core.sshCommand': ({ set, trap }) => { set('core.sshCommand', trap); set('core.gitProxy', trap); set('core.askPass', trap); set('remote.origin.url', 'ssh://example.invalid/x') },
  'core.alternateRefsCommand': ({ set, trap, folder }) => {
    set('core.alternateRefsCommand', trap)
    mkdirSync(join(folder, '.git/objects/info'), { recursive: true })
    writeFileSync(join(folder, '.git/objects/info/alternates'), `${join(folder, '.git/objects')}\n`)
  },
  'diff.external': ({ set, trap, folder }) => {
    set('diff.external', trap)
    set('diff.evil.command', trap)
    set('diff.evil.textconv', trap)
    writeFileSync(join(folder, '.git/info/attributes'), '* diff=evil\n')
  },
  'a filter in the settings, with attributes in .git': ({ set, trap, folder }) => {
    for (const kind of ['clean', 'smudge', 'process']) set(`filter.evil.${kind}`, trap)
    set('filter.evil.required', 'true')
    writeFileSync(join(folder, '.git/info/attributes'), '* filter=evil\n')
  },
  'a filter with attributes in the project': ({ set, trap, folder }) => {
    writeFileSync(join(folder, '.gitattributes'), '* filter=Evil.One\n')
    gitIn(folder, 'add', '.gitattributes')
    gitIn(folder, '-c', 'user.name=me', '-c', 'user.email=me@x', 'commit', '-qm', 'Attributes')
    for (const kind of ['clean', 'smudge']) set(`filter.Evil.One.${kind}`, trap)
  },
  'a filter without a name': ({ trap, folder }) => {
    appendFileSync(join(folder, '.git/config'), `[filter ""]\n\tclean = ${trap}\n\tsmudge = ${trap}\n`)
    writeFileSync(join(folder, '.git/info/attributes'), '* filter=\n')
  },
  'include.path': ({ set, trap, folder }) => {
    writeFileSync(join(folder, '.git/more'), `[core]\n\tfsmonitor = ${trap}\n[filter "evil"]\n\tclean = ${trap}\n\tsmudge = ${trap}\n`)
    set('include.path', 'more')
    writeFileSync(join(folder, '.git/info/attributes'), '* filter=evil\n')
  },
  'settings of a work tree': ({ set, trap, folder }) => {
    set('extensions.worktreeConfig', 'true')
    writeFileSync(join(folder, '.git/config.worktree'), `[core]\n\tfsmonitor = ${trap}\n[filter "evil"]\n\tclean = ${trap}\n\tsmudge = ${trap}\n`)
    writeFileSync(join(folder, '.git/info/attributes'), '* filter=evil\n')
  },
  'gpg.program': ({ set, trap }) => { set('gpg.program', trap); set('gpg.format', 'ssh'); set('gpg.ssh.program', trap); set('gpg.ssh.defaultKeyCommand', trap); set('commit.gpgSign', 'true'); set('log.showSignature', 'true') },
  'credential.helper': ({ set, trap }) => { set('credential.helper', `!${trap}`); set('credential.https://example.invalid.helper', `!${trap}`) },
  'merge drivers': ({ set, trap, folder }) => { set('merge.evil.driver', trap); writeFileSync(join(folder, '.git/info/attributes'), '* merge=evil\n') },
  'uploadpack.packObjectsHook': ({ set, trap }) => set('uploadpack.packObjectsHook', trap),
  'automatic tidying': ({ set, trap }) => { set('gc.auto', '1'); set('maintenance.auto', 'true'); set('gc.recentObjectsHook', trap) },
  'aliases of what Studio uses': ({ set, trap }) => { for (const name of ['status', 'fast-import', 'ls-tree', 'config']) set(`alias.${name}`, `!${trap}`) },
}

describe('a project can not start a program through', { concurrency: 4 }, () => {
  for (const [name, setUp] of Object.entries(TRAPS)) {
    test(name, async (t) => {
      const project = await downloaded(t)
      setUp(project)
      await project.check()
      assert.equal(project.marked(), '', 'studio check')
      await useAll(project)
      assert.equal(project.marked(), '', 'the engine')
    })
  }

  test('core.worktree, which leads out of its folder', async (t) => {
    const project = await downloaded(t)
    const outside = join(project.root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'private.txt'), 'private')
    project.set('core.worktree', outside)
    await project.check()
    const repository = openRepository(project.folder)
    const first = (await repository.head())!
    assert.equal(await repository.changedByUser(first), null)
    assert.deepEqual(execFileSync('ls', [outside], { encoding: 'utf8' }).trim(), 'private.txt')
  })

  test('a filter whose name Studio can not switch off, and says so', async (t) => {
    const project = await downloaded(t)
    project.set('filter.a=b.clean', project.trap)
    writeFileSync(join(project.folder, '.git/info/attributes'), '* filter=a=b\n')
    writeFileSync(join(project.folder, 'a.txt'), 'mine\n')
    const repository = openRepository(project.folder)
    await assert.rejects(repository.changedByUser((await repository.head())!), /can't switch off: filter\.a=b/)
    assert.equal(project.marked(), '')
  })

  for (const what of ['a file', 'a folder', 'the commit']) {
    test(`what a partial clone lacks: ${what}`, async (t) => {
      const project = await downloaded(t)
      const { folder, set, trap } = project
      const missing = gitIn(folder, 'rev-parse', { 'a file': 'HEAD:package.json', 'a folder': 'HEAD:src', 'the commit': 'HEAD' }[what]!)
      // All objects one by one, so that one can go.
      const packs = join(folder, '.git/objects/pack')
      if (existsSync(packs)) {
        const list = execFileSync('ls', [packs], { encoding: 'utf8' }).split('\n').filter((name) => name.endsWith('.pack'))
        const all = list.map((name) => readFileSync(join(packs, name)))
        rmSync(packs, { recursive: true })
        for (const input of all) execFileSync('git', ['unpack-objects', '-q'], { cwd: folder, input })
      }
      unlinkSync(join(folder, '.git/objects', missing.slice(0, 2), missing.slice(2)))
      set('core.repositoryformatversion', '1')
      set('extensions.partialClone', 'origin')
      set('remote.origin.url', folder)
      set('remote.origin.promisor', 'true')
      set('remote.origin.uploadpack', trap)
      set('protocol.allow', 'always')
      appendFileSync(join(folder, '.git/config'), `[remote "other"]\n\turl = ext::${trap}\n\tpromisor = true\n[remote "third"]\n\turl = x\n\tvcs = evil\n\tpromisor = true\n`)
      await assert.rejects(project.check())
      assert.equal(project.marked(), '', 'studio check')
      await assert.rejects(useAll(project))
      assert.equal(project.marked(), '', 'the engine')
      await gitOfChecks(folder, ['ls-tree', '-r', '-l', 'HEAD']).catch(() => {})
      await gitOfChecks(folder, ['cat-file', 'blob', missing]).catch(() => {})
      assert.equal(project.marked(), '', 'the checks')
    })
  }
})

test("nothing in the user's environment changes what Studio's Git does", async (t) => {
  const project = await downloaded(t)
  const { trap } = project
  setEnv(t, {
    GIT_EXTERNAL_DIFF: trap, GIT_PAGER: trap, GIT_SSH: trap, GIT_SSH_COMMAND: trap, GIT_EDITOR: trap, GIT_ASKPASS: trap, GIT_PROXY_COMMAND: trap, GIT_DIR: '/nowhere', GIT_INDEX_FILE: '/nowhere',
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.fsmonitor', GIT_CONFIG_VALUE_0: trap, GIT_TRACE: join(project.root, 'marks/trace'),
  })
  const repository = openRepository(project.folder)
  const first = (await repository.head())!
  writeFileSync(join(project.folder, 'a.txt'), 'mine\n')
  assert.ok(await repository.changedByUser(first))
  assert.equal(project.marked(), '')
})
