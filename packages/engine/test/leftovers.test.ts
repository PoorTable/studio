import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { readPlain, readResult, removeFolder } from '../src/leftovers.ts'
import { openRepository } from '../src/repository.ts'

const START = { '.gitignore': 'node_modules/\n.next/\n*.log\n', 'a.txt': 'one\n', 'src/b.txt': 'two\n', 'src/features/x/index.ts': 'export {}\n' }

/** A project, and a copy of it in which `leave` stands for an agent. */
async function after(t: TestContext, leave: (copy: string, write: (path: string, content: string) => void) => void) {
  const root = tempFolder(t)
  const [folder, copy] = [join(root, 'project'), join(root, 'copy')]
  mkdirSync(folder)
  const repository = openRepository(folder)
  await repository.create()
  const base = await repository.write({ parent: null, files: new Map(Object.entries(START).map(([path, text]) => [path, Buffer.from(text)])), message: 'Start', name: 'start' })
  await repository.moveTo(base, null)
  await repository.copyTo(copy, base, { history: 1 })
  leave(copy, (path, content) => {
    mkdirSync(dirname(join(copy, path)), { recursive: true })
    writeFileSync(join(copy, path), content)
  })
  const { files, problems, isTooMuch } = await readResult(repository, base, copy, join(root, 'rules'))
  return { root, repository, base, problems, files, isTooMuch, changes: Object.fromEntries([...files].map(([path, content]) => [path, Buffer.isBuffer(content) ? content.toString() : content])) }
}

test('finds what was added, changed and removed, and nothing else', async (t) => {
  const { changes, problems } = await after(t, (copy, write) => {
    write('a.txt', 'new\n')
    write('src/features/x/list.ts', 'export const list = 1\n')
    rmSync(join(copy, 'src/b.txt'))
  })
  assert.deepEqual([changes, problems], [{ 'a.txt': 'new\n', 'src/features/x/list.ts': 'export const list = 1\n', 'src/b.txt': null }, []])
})

test("leaves out what the project ignores, by the project's rules and not by the agent's", async (t) => {
  const { changes, problems } = await after(t, (copy, write) => {
    write('node_modules/x/index.js', 'x')
    symlinkSync('../x', join(copy, 'node_modules/link'))
    write('src/node_modules/y.js', 'x')
    write('.next/cache/1', 'x')
    symlinkSync('/etc', join(copy, '.next/etc'))
    write('src/debug.log', 'x')
    write('src/hidden.ts', 'x')
    write('src/.gitignore', 'hidden.ts\n')
  })
  assert.deepEqual(Object.keys(changes), ['src/hidden.ts'])
  assert.deepEqual(problems.length, 1)
  assert.match(problems[0]!, /src\/\.gitignore/)
})

test('refuses links, also to folders and also in place of a file or folder of the project', async (t) => {
  const { files, problems } = await after(t, (copy) => {
    symlinkSync('/etc/hosts', join(copy, 'hosts.txt'))
    symlinkSync('/etc', join(copy, 'src/etc'))
    rmSync(join(copy, 'a.txt'))
    symlinkSync('src/b.txt', join(copy, 'a.txt'))
    rmSync(join(copy, 'src/features'), { recursive: true })
    symlinkSync('/etc', join(copy, 'src/features'))
    linkSync(join(copy, 'src/b.txt'), join(copy, 'src/hard.txt'))
  })
  for (const path of ['hosts.txt', 'src/etc', 'a.txt', 'src/features', 'src/hard.txt']) assert.ok(problems.some((each) => each.startsWith(`${path} `)), `${path}: ${problems.join(' | ')}`)
  assert.deepEqual([...files].filter(([, content]) => content !== null), [])
})

test('refuses pipes without waiting for them', { timeout: 10_000 }, async (t) => {
  const { problems } = await after(t, (copy) => {
    execFileSync('mkfifo', [join(copy, 'src/pipe')])
    rmSync(join(copy, 'a.txt'))
    execFileSync('mkfifo', [join(copy, 'a.txt')])
  })
  assert.equal(problems.length, 2)
})

test("whatever happened to the copy's Git has no effect, and nothing in it runs", async (t) => {
  const { root, changes, problems, repository, base } = await after(t, (copy, write) => {
    const trace = join(dirname(copy), 'trace')
    rmSync(join(copy, '.git'), { recursive: true })
    write('.git/config', `[core]\n\tfsmonitor = "touch '${trace}'"\n\thooksPath = hooks\n[filter "x"]\n\tclean = touch '${trace}'\n`)
    write('.git/HEAD', 'ref: refs/heads/main\n')
    write('.git/hooks/post-checkout', `#!/bin/sh\ntouch '${trace}'\n`)
    write('.git/info/attributes', '* filter=x\n')
    write('a.txt', 'new\n')
  })
  assert.deepEqual([changes, problems, existsSync(join(root, 'trace'))], [{ 'a.txt': 'new\n' }, [], false])
  assert.equal((await repository.tree(base)).size, 4)
})

test('refuses files that change how Git works, in any spelling and any folder', async (t) => {
  const { files, problems } = await after(t, (_, write) => {
    for (const path of ['.gitattributes', '.gitmodules', 'src/.git/hooks/pre-commit', 'src/x/.GitAttributes', 'src/.g\u200cit/config', 'src/git~1/config']) write(path, 'x')
  })
  assert.deepEqual([...files.keys()], [])
  assert.equal(problems.length, 6, problems.join('\n'))
})

test('refuses names that would garble a page or a terminal, and files that are too large', async (t) => {
  const { files, problems } = await after(t, (_, write) => {
    write('src/a\nb.ts', 'x')
    write('src/\u001b[31mred.ts', 'x')
    write('src/large.ts', 'x'.repeat(11 * 1024 * 1024))
    write('src/fine name.ts', 'x')
  })
  assert.deepEqual([...files.keys()], ['src/fine name.ts'])
  assert.equal(problems.length, 3)
  assert.ok(problems.every((each) => !/[\u0000-\u001f]/.test(each)))
})

test('takes nothing when the changes are too large together, and stops reading then', async (t) => {
  const { files, problems, isTooMuch } = await after(t, (_, write) => {
    write('a.txt', 'new\n')
    for (let number = 0; number < 40; number++) write(`src/large-${number}.bin`, String(number).padEnd(9 * 1024 * 1024))
  })
  assert.deepEqual([files.size, isTooMuch, problems.length], [0, true, 1])
  assert.match(problems[0]!, /more than 50 MB/)
})

test('takes nothing when there are too many files', async (t) => {
  const { files, problems, isTooMuch } = await after(t, (_, write) => {
    write('a.txt', 'new\n')
    for (let number = 0; number < 20_001; number++) write(`src/many/${number}`, '')
  })
  assert.deepEqual([files.size, isTooMuch, problems.length], [0, true, 1])
  assert.match(problems[0]!, /more than 20000 files/)
})

test('refuses a folder that can not be read, and can still remove it', async (t) => {
  const { root, problems } = await after(t, (copy, write) => {
    write('src/closed/x.ts', 'x')
    chmodSync(join(copy, 'src/closed'), 0)
  })
  assert.equal(problems.length, 1)
  await removeFolder(join(root, 'copy'))
  assert.equal(existsSync(join(root, 'copy')), false)
})

test('removing a folder never follows a link out of it', async (t) => {
  const root = tempFolder(t)
  mkdirSync(join(root, 'mine'))
  writeFileSync(join(root, 'mine/keep.txt'), 'x')
  mkdirSync(join(root, 'copy/closed'), { recursive: true })
  symlinkSync(join(root, 'mine'), join(root, 'copy/link'))
  symlinkSync(join(root, 'mine'), join(root, 'copy/closed/link'))
  chmodSync(join(root, 'copy/closed'), 0)
  await removeFolder(join(root, 'copy'))
  assert.deepEqual([existsSync(join(root, 'copy')), readFileSync(join(root, 'mine/keep.txt'), 'utf8')], [false, 'x'])
})

test('reads one file only when it is an ordinary one inside the folder', async (t) => {
  const root = tempFolder(t)
  writeFileSync(join(root, 'fine.yaml'), 'done: true')
  writeFileSync(join(root, 'empty.yaml'), '')
  symlinkSync('/etc/hosts', join(root, 'link.yaml'))
  symlinkSync('/etc', join(root, 'folder'))
  mkdirSync(join(root, 'dir.yaml'))
  assert.equal((await readPlain(root, 'fine.yaml', 100)).bytes?.toString(), 'done: true')
  assert.equal((await readPlain(root, 'empty.yaml', 100)).bytes?.toString(), '')
  assert.equal((await readPlain(root, 'nothing.yaml', 100)).missing, true)
  for (const [path, limit] of [['link.yaml', 1e6], ['folder/hosts', 1e6], ['dir.yaml', 100], ['fine.yaml', 5], ['../x', 100], ['/etc/hosts', 1e6]] as const) {
    const { bytes, problem } = await readPlain(root, path, limit)
    assert.ok(bytes === undefined && problem, path)
  }
})
