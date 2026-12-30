import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'
import { openRepository, type Files } from '../src/repository.ts'
import { beforeGit } from './slow-git.ts'

const text = (files: Record<string, string | null>): Files => new Map(Object.entries(files).map(([path, content]) => [path, content === null ? null : Buffer.from(content)]))

async function project(t: TestContext, files: Record<string, string> = { 'a.txt': 'one\n', 'src/b.txt': 'two\n' }) {
  const folder = join(tempFolder(t), "it's a [project]")
  mkdirSync(folder)
  const repository = openRepository(folder)
  await repository.create()
  const first = await repository.write({ parent: null, files: text(files), message: 'Start', name: 'start' })
  await repository.moveTo(first, null)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=me', '-c', 'user.email=me@x', ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  return { folder, repository, first, git, read: (path: string) => readFileSync(join(folder, path), 'utf8') }
}

test('writes a commit without touching the folder, then moves the folder to it', async (t) => {
  const { folder, repository, first, git, read } = await project(t)
  assert.deepEqual([read('a.txt'), git('status', '--porcelain'), git('log', '--format=%s')], ['one\n', '', 'Start'])
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n', 'src/b.txt': null, 'x y/ü"\\.txt': 'odd\n' }), message: 'Say “more”\n\nR1.1', name: 'work' })
  assert.deepEqual([read('a.txt'), git('status', '--porcelain')], ['one\n', ''])
  await repository.moveTo(next, first)
  assert.deepEqual([read('a.txt'), read('x y/ü"\\.txt'), existsSync(join(folder, 'src')), git('status', '--porcelain')], ['new\n', 'odd\n', false, ''])
  assert.equal(git('log', '-1', '--format=%an|%s|%b'), 'Studio|Say “more”|R1.1')
  assert.equal((await repository.read(next, 'a.txt'))?.toString(), 'new\n')
  assert.equal(await repository.read(next, 'nothing.txt'), null)
})

test('moving again after it was cut off in the middle ends in the same state', async (t) => {
  const { folder, repository, first, git, read } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n', 'c.txt': 'three\n', 'src/b.txt': null }), message: 'Next', name: 'work' })
  writeFileSync(join(folder, 'a.txt'), 'new\n') // Some files are there, the branch isn't.
  await repository.moveTo(next, first)
  assert.deepEqual([read('a.txt'), read('c.txt'), git('status', '--porcelain'), git('rev-parse', 'HEAD')], ['new\n', 'three\n', '', next])
  await repository.moveTo(next, first)
  assert.equal(git('status', '--porcelain'), '')
})

test('never overwrites what the user has just changed, and leaves the rest of their changes alone', async (t) => {
  const { folder, repository, first, read, git } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
  writeFileSync(join(folder, 'a.txt'), 'mine\n')
  await assert.rejects(repository.moveTo(next, first), /a\.txt/)
  assert.deepEqual([read('a.txt'), git('rev-parse', 'HEAD')], ['mine\n', first])
  writeFileSync(join(folder, 'a.txt'), 'one\n')
  writeFileSync(join(folder, 'src/b.txt'), 'mine\n')
  await repository.moveTo(next, first)
  assert.deepEqual([read('a.txt'), read('src/b.txt'), git('status', '--porcelain')], ['new\n', 'mine\n', 'M src/b.txt'])
})

test('a commit from the very last moment stays, and the work goes on top', async (t) => {
  const { folder, repository, first, read, git } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n', 'src/b.txt': null }), message: 'Next', name: 'work' })
  // The files are in the folder already, and only the branch has to move.
  beforeGit(t, 'update-ref', `(cd '${folder.replaceAll("'", "'\\''")}' && echo mine > mine.txt && "$real" add mine.txt && "$real" -c user.name=me -c user.email=me@x commit -qm Mine)`)
  const now = await repository.moveTo(next, first)
  assert.notEqual(now, next)
  assert.equal(git('rev-parse', 'HEAD'), now)
  assert.deepEqual([read('a.txt'), read('mine.txt'), existsSync(join(folder, 'src')), git('status', '--porcelain')], ['new\n', 'mine\n', false, ''])
  assert.ok(git('log', '--format=%s').split('\n').includes('Mine'))
})

test('an edit from the very last moment stays', async (t) => {
  const { folder, repository, first, read, git } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
  beforeGit(t, '--index-info', `echo mine > '${folder.replaceAll("'", "'\\''")}/a.txt'`)
  await assert.rejects(repository.moveTo(next, first), /a\.txt/)
  assert.deepEqual([read('a.txt'), git('rev-parse', 'HEAD')], ['mine\n', first])
})

test('what the user has prepared for a commit stays prepared', async (t) => {
  const { folder, repository, first, git } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
  writeFileSync(join(folder, 'src/b.txt'), 'prepared\n')
  git('add', 'src/b.txt')
  writeFileSync(join(folder, 'src/b.txt'), 'and changed again\n')
  await repository.moveTo(next, first)
  assert.equal(git('show', ':src/b.txt'), 'prepared')
  writeFileSync(join(folder, 'a.txt'), 'prepared\n')
  git('add', 'a.txt')
  writeFileSync(join(folder, 'a.txt'), 'new\n')
  const later = await repository.write({ parent: next, files: text({ 'a.txt': 'later\n' }), message: 'Later', name: 'work' })
  await assert.rejects(repository.moveTo(later, next), /a\.txt/)
  assert.equal(git('show', ':a.txt'), 'prepared')
})

test('waits for the user when another Git is at work', async (t) => {
  const { folder, repository, first, read } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
  writeFileSync(join(folder, '.git/index.lock'), '')
  await assert.rejects(repository.moveTo(next, first), /Another Git command is at work/)
  assert.equal(read('a.txt'), 'one\n')
  rmSync(join(folder, '.git/index.lock'))
  assert.equal(await repository.moveTo(next, first), next)
})

test('a file whose name changes only in capital letters is there afterwards on every computer', async (t) => {
  const { repository, first, read, git } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': null, 'A.txt': 'new\n' }), message: 'Next', name: 'work' })
  await repository.moveTo(next, first)
  assert.deepEqual([read('A.txt'), git('status', '--porcelain')], ['new\n', ''])
})

test('never writes through a link that the user has put in the way', async (t) => {
  const { folder, repository, first } = await project(t)
  const outside = tempFolder(t)
  const next = await repository.write({ parent: first, files: text({ 'src/new.txt': 'x' }), message: 'Next', name: 'work' })
  rmSync(join(folder, 'src'), { recursive: true })
  symlinkSync(outside, join(folder, 'src'))
  await assert.rejects(repository.moveTo(next, first))
  assert.equal(existsSync(join(outside, 'new.txt')), false)
})

test('takes over what the user changed, committed or not', async (t) => {
  const { folder, repository, first, git } = await project(t, { '.gitignore': 'secret.env\n', 'a.txt': 'one\n' })
  assert.equal(await repository.changedByUser(first), null)
  writeFileSync(join(folder, 'a.txt'), 'mine\n')
  writeFileSync(join(folder, 'new.txt'), 'mine too\n')
  writeFileSync(join(folder, 'secret.env'), 'key')
  mkdirSync(join(folder, '.studio'))
  writeFileSync(join(folder, '.studio/journal.jsonl'), 'x')
  const mine = await repository.changedByUser(first)
  assert.ok(mine)
  assert.deepEqual([...(await repository.tree(mine)).keys()].sort(), ['.gitignore', 'a.txt', 'new.txt'])
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(await repository.changedByUser(mine), null)
  writeFileSync(join(folder, 'a.txt'), 'again\n')
  git('commit', '-qam', 'by hand')
  assert.equal(await repository.changedByUser(mine), git('rev-parse', 'HEAD'))
})

test("names files that look as if they hold keys, and doesn't save them", async (t) => {
  const { folder, repository, first, git } = await project(t)
  const status = () => git('status', '--porcelain', '--untracked-files=all')
  mkdirSync(join(folder, 'deep/er'), { recursive: true })
  for (const path of ['.env', '.env.local', '.envrc', 'deep/er/.ENV.production', 'server.pem', 'deep/tls.key', 'id_rsa', 'deep/id_ed25519', 'credentials.json', '.npmrc', 'cert.p12', 'secrets.yaml']) {
    writeFileSync(join(folder, path), 'key')
    writeFileSync(join(folder, 'a.txt'), `with ${path}\n`)
    const before = status()
    await assert.rejects(repository.changedByUser(first), (error: Error) => error.message.includes(`passwords: ${path}. `) && error.message.includes('.gitignore'), path)
    assert.deepEqual([status(), git('rev-parse', 'HEAD')], [before, first], path)
    rmSync(join(folder, path))
  }
  for (const path of ['.env.example', 'id_rsa.pub', 'keyboard.ts', 'credentials.ts', 'env.d.ts', 'monkey.png']) writeFileSync(join(folder, path), 'fine')
  assert.ok(await repository.changedByUser(first))
})

test('a file that looks secret and appears while Studio saves is left out as well', async (t) => {
  const { folder, repository, first, git } = await project(t)
  writeFileSync(join(folder, 'a.txt'), 'mine\n')
  beforeGit(t, 'add', `echo key > '${folder.replaceAll("'", "'\\''")}/.env'`)
  await assert.rejects(repository.changedByUser(first), /passwords: \.env\. /)
  assert.deepEqual([git('ls-files', '.env'), git('rev-parse', 'HEAD')], ['', first])
})

test('what the user ignores or has committed knowingly stops nothing', async (t) => {
  const { folder, repository, first, git } = await project(t)
  writeFileSync(join(folder, '.env'), 'key')
  writeFileSync(join(folder, 'talk.key'), 'slides')
  writeFileSync(join(folder, '.gitignore'), '.env\n')
  git('add', 'talk.key')
  git('commit', '-qm', 'My slides')
  writeFileSync(join(folder, 'talk.key'), 'more slides')
  const mine = (await repository.changedByUser(first))!
  assert.deepEqual([...(await repository.tree(mine)).keys()].sort(), ['.gitignore', 'a.txt', 'src/b.txt', 'talk.key'])
})

test('says what to do when saved work is gone from the history, or a merge is open', async (t) => {
  const { folder, repository, first, git } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
  await repository.moveTo(next, first)
  git('reset', '-q', '--hard', first)
  await assert.rejects(repository.changedByUser(next), new RegExp(`${next.slice(0, 10)}`))
  git('reset', '-q', '--hard', next)
  writeFileSync(join(folder, '.git/MERGE_HEAD'), `${first}\n`)
  await assert.rejects(repository.changedByUser(next), /merge/)
})

test('puts work onto a newer version when nobody touched the same files, and says so when they did', async (t) => {
  const { repository, first } = await project(t)
  const work = await repository.write({ parent: first, files: text({ 'w.txt': 'work', 'src/b.txt': null }), message: 'Work', name: 'work' })
  const other = await repository.write({ parent: first, files: text({ 'a.txt': 'user' }), message: 'User', name: 'user' })
  const both = await repository.onto(other, { base: first, commit: work }, 'both')
  assert.ok(both)
  assert.deepEqual([...(await repository.tree(both)).keys()].sort(), ['a.txt', 'w.txt'])
  assert.equal((await repository.read(both, 'a.txt'))?.toString(), 'user')
  assert.equal(await repository.onto(first, { base: first, commit: work }, 'same'), work)
  const clash = await repository.write({ parent: first, files: text({ 'src/b.txt': 'user' }), message: 'User', name: 'user' })
  assert.equal(await repository.onto(clash, { base: first, commit: work }, 'both'), null)
  const sameAdded = await repository.write({ parent: first, files: text({ 'w.txt': 'other' }), message: 'User', name: 'user' })
  assert.equal(await repository.onto(sameAdded, { base: first, commit: work }, 'both'), null)
})

test('a copy has its own Git without a way back to the project', async (t) => {
  const { folder, repository, first } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
  const copy = join(tempFolder(t), 'copy')
  await repository.copyTo(copy, next, { history: 2 })
  assert.equal(readFileSync(join(copy, 'a.txt'), 'utf8'), 'new\n')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: copy, encoding: 'utf8' }).trim()
  assert.deepEqual([git('rev-parse', 'HEAD'), git('diff', '--name-only', first), git('remote')], [next, 'a.txt', ''])
  assert.equal(spawnSync('grep', ['-rlF', folder, copy]).status, 1, 'something in the copy names the project')
})

test('a copy can show earlier work as open changes', async (t) => {
  const { repository, first } = await project(t)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n', 'n.txt': 'n' }), message: 'Next', name: 'work' })
  const copy = join(tempFolder(t), 'copy')
  await repository.copyTo(copy, next, { history: 1, head: first })
  assert.equal(readFileSync(join(copy, 'a.txt'), 'utf8'), 'new\n')
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: copy, encoding: 'utf8' }), ' M a.txt\n?? n.txt\n')
})

test("no hook and no monitor of the project's own runs", async (t) => {
  const { folder, repository, first, git, read } = await project(t, { 'a.txt': 'one\n', '.gitattributes': '*.txt filter=evil\n' })
  const trace = join(folder, '.git', 'trace')
  mkdirSync(join(folder, '.git/hooks'), { recursive: true })
  for (const hook of ['pre-commit', 'post-checkout', 'post-merge', 'reference-transaction', 'post-index-change', 'prepare-commit-msg']) {
    writeFileSync(join(folder, '.git/hooks', hook), `#!/bin/sh\necho ${hook} >> "${trace}"\n`, { mode: 0o755 })
  }
  git('config', 'core.fsmonitor', `sh -c 'echo fsmonitor >> "${trace}"'`)
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
  await repository.moveTo(next, first)
  writeFileSync(join(folder, 'a.txt'), 'mine\n')
  await repository.changedByUser(next)
  await repository.copyTo(join(tempFolder(t), 'copy'), next, { history: 1 })
  assert.equal(existsSync(trace) ? read('.git/trace') : '', '')
})

test("never runs a program from the project, although `npm run` puts those first", async (t) => {
  const { folder, repository, first } = await project(t)
  const own = join(folder, 'node_modules/.bin')
  const trace = join(folder, '..', 'trace')
  mkdirSync(own, { recursive: true })
  for (const name of ['git', 'git-upload-pack', 'sh']) writeFileSync(join(own, name), `#!/bin/sh\necho ${name} >> '${trace}'\nexit 1\n`, { mode: 0o755 })
  setEnv(t, { PATH: `${own}:node_modules/.bin:${process.env.PATH}` })
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Change it', name: 'work' })
  await repository.moveTo(next, first)
  await repository.copyTo(join(tempFolder(t), 'copy'), next, { history: 1 })
  assert.ok(!existsSync(trace))
})

test('a project may write its files with other line ends', async (t) => {
  const { folder, repository, first, git, read } = await project(t, { 'a.txt': 'one\n', '.gitattributes': '*.txt text eol=crlf\n' })
  const next = await repository.write({ parent: first, files: text({ 'a.txt': 'two\n' }), message: 'Next', name: 'work' })
  await repository.moveTo(next, first)
  assert.equal(read('a.txt'), 'two\r\n')
  const last = await repository.write({ parent: next, files: text({ 'a.txt': 'three\n' }), message: 'Last', name: 'work' })
  await repository.moveTo(last, next)
  assert.deepEqual([read('a.txt'), git('status', '--porcelain')], ['three\r\n', ''])
  const more = await repository.write({ parent: last, files: text({ 'a.txt': 'four\n' }), message: 'More', name: 'work' })
  writeFileSync(join(folder, 'a.txt'), 'mine\r\n')
  await assert.rejects(repository.moveTo(more, last), /You changed a\.txt/)
})

test('keeps both what the user prepared for a commit and what they changed after that', async (t) => {
  const { folder, repository, first, git, read } = await project(t)
  writeFileSync(join(folder, 'a.txt'), 'prepared\n')
  git('add', 'a.txt')
  writeFileSync(join(folder, 'a.txt'), 'tried out\n')
  const mine = (await repository.changedByUser(first))!
  assert.deepEqual([git('show', `${mine}~:a.txt`), git('show', `${mine}:a.txt`), git('rev-parse', `${mine}~2`)], ['prepared', 'tried out', first])
  assert.deepEqual([read('a.txt'), git('status', '--porcelain'), git('rev-parse', 'HEAD')], ['tried out\n', '', mine])
})

for (const [name, saved, expected] of [['', null, ['edited\n', null]], [' and saved the file again', 'again\n', ['again\n', 'edited\n']]] as const) {
  test(`an edit that was set aside when Studio was killed comes back${name && ', also when the user has gone on'}${name}`, async (t) => {
    const { folder, repository, first } = await project(t)
    const next = await repository.write({ parent: first, files: text({ 'a.txt': 'new\n' }), message: 'Next', name: 'work' })
    const ready = join(folder, '.git/studio-next')
    mkdirSync(ready)
    writeFileSync(join(ready, 'aside-from'), 'a.txt')
    writeFileSync(join(ready, 'aside'), 'edited\n')
    rmSync(join(folder, 'a.txt'))
    if (saved) writeFileSync(join(folder, 'a.txt'), saved)
    await assert.rejects(repository.moveTo(next, first), /You changed a\.txt/)
    const now = ['a.txt', 'a.txt.yours-1'].map((path) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf8') : null))
    assert.deepEqual(now, expected)
  })
}
