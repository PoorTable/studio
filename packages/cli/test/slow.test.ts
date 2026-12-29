import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { PageApp } from '../../page/browser/types.ts'
import { computer, fakeAgent, started, visit } from './fixture.ts'

const skip = process.env.STUDIO_SLOW !== '1' && 'STUDIO_SLOW=1 runs it. It needs the internet, the browser for the checks, 1 GB of disk and a few minutes.'

test('from one sentence to a finished site, although the agent breaks a rule and then forgets something', { skip, timeout: 20 * 60_000 }, async (t) => {
  // Not in the temp folder, where a preview keeps a processor busy.
  const cache = join(homedir(), '.cache')
  mkdirSync(cache, { recursive: true })
  const root = mkdtempSync(join(cache, 'studio-slow-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const agent = fakeAgent('codex-acp', (folder) => {
    cpSync(join(import.meta.dirname, 'site-agent.ts'), join(folder, 'site-agent.ts'))
    return [{ run: ['node', join(folder, 'site-agent.ts')] }, { say: 'Done. Every test passes!' }]
  })
  const { start, studio } = computer(t, agent, root)
  const env = { STUDIO_APPS: join(root, 'apps'), OPENAI_API_KEY: 'sk-pretend' }

  const running = started(t, start(['--no-open', '--port', '0'], env))
  await running.says(/Press Ctrl\+C/)
  const page = await visit(running.addresses()[0]!)
  const { id } = JSON.parse((await page.post('/api/apps', { idea: 'A guest book for our holiday cottage' })).text)
  const act = async (action: object) => assert.equal((await page.post(`/api/apps/${id}/act`, action)).status, 204)

  /** The state as the page gets it. */
  const state = () => new Promise<PageApp>((resolve, reject) => {
    const request = get(`${page.origin}/api/events?app=${id}`, { headers: page.own, agent: false }, async (response) => {
      let text = ''
      for await (const part of response.setEncoding('utf8')) {
        text += part
        const found = /^event: app\ndata: (.*)\n\n/m.exec(text)
        if (found) return resolve(JSON.parse(found[1]!))
      }
    })
    request.on('error', reject)
  })
  let app = await state()
  for (const seen = new Set<string>(); app.step !== 'done'; app = await state()) {
    const now = [app.step, app.waiting?.for, app.doing, ...app.tasks.map(({ status, attempt }) => `${status} ${attempt}`)].filter(Boolean).join(', ')
    if (!seen.has(now)) t.diagnostic(now)
    seen.add(now)
    if (app.waiting?.for === 'brief') await act({ do: 'approve-brief', brief: app.brief })
    else if (app.waiting?.for === 'look' && app.look!.pages.length > 0) {
      for (const address of app.look!.pages) assert.match(await (await fetch(address!)).text(), /Sign the book/)
      await act({ do: 'approve-look', direction: 0 })
    } else if (app.waiting) assert.notEqual(app.waiting.for, 'problem', JSON.stringify(app.waiting))
    await new Promise((wait) => setTimeout(wait, 500))
  }

  // Finished, with proof from a real browser that the page can show.
  const [{ evidence }] = app.tasks as [PageApp['tasks'][number]]
  assert.deepEqual(evidence!.checks.map(({ outcome }) => outcome), Array(8).fill('passed'))
  assert.deepEqual(evidence!.criteria.map((each) => `${each.id} ${each.outcome}`), ['R1.1 passed', 'R1.2 passed', 'R1.3 not-tested'])
  assert.equal(evidence!.builtBy.attempts, 3)
  const picture = await page.raw(`/evidence/${id}/T1/${evidence!.criteria[0]!.screenshots[0]!.file}`)
  assert.deepEqual([picture.status, picture.headers['content-type']], [200, 'image/png'])

  // What broke a rule or didn't work was refused, for that reason, and left nothing behind.
  const folder = join(root, 'apps', id)
  const refused = readFileSync(join(folder, '.studio/journal.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(({ is }) => is === 'work-refused')
  assert.deepEqual(refused.map(({ checks }) => checks.find(({ outcome }: { outcome: string }) => outcome === 'failed').check), ['scope', 'acceptance'])
  assert.match(refused[0].problems.join(), /src\/ui\/button\.module\.css: The shared components can't change/)
  assert.match(refused[1].problems.join(), /R1\.2/)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim()
  assert.equal(git('log', '--format=%h', '--', 'src/ui/button.module.css').split('\n').length, 1, 'only the starter wrote it')
  assert.equal(git('status', '--porcelain'), '')
  assert.match(readFileSync(join(folder, 'studio/evidence/index.html'), 'utf8'), /Everything a machine can test passed\. The rest is for you to judge/)
  const words = async () => {
    app = await state()
    return app.preview ? (await (await fetch(app.preview)).text()).replace(/<script[^]*?<\/script>|<[^>]+>/g, ' ').replace(/\s+/g, ' ') : ''
  }
  await t.waitFor(async () => assert.match(await words(), /Who was here Nobody has signed yet/), { timeout: 60_000, interval: 500 })

  assert.equal(await running.stop(), 0, running.said.errors)
  assert.equal(running.said.errors.replace(/\nStopping Studio.*\n/, ''), '')
  await assert.rejects(fetch(app.preview!))
  const left = () => execFileSync('ps', ['-axo', 'command'], { encoding: 'utf8' }).split('\n').filter((line) => line.includes(root))
  assert.deepEqual(left(), [])

  // Without Studio and without any AI.
  const fine = await studio(['check'], { cwd: folder })
  t.diagnostic(fine.stdout)
  assert.equal(fine.code, 0, fine.stdout + fine.stderr)
  assert.match(fine.stdout, /^✓ Does what the brief says .*\n✓ Accessible [^]*Every check passed\.\nOnly a person can judge: R1\.3\n$/m)
  const actions = join(folder, 'src/features/guests/actions.ts')
  writeFileSync(actions, readFileSync(actions, 'utf8').replace('Enter your name.', 'Something is wrong.'))
  const broken = await studio(['check'], { cwd: folder })
  t.diagnostic(broken.stdout)
  assert.equal(broken.code, 1, broken.stdout + broken.stderr)
  assert.match(broken.stdout, /^✗ Does what the brief says .*\n {4}tests\/acceptance\/R1\.spec\.ts:\d+ .*R1\.2/m)
  const stopped = started(t, start(['check'], {}, folder))
  await stopped.says(/✓ Clean code/, 180_000)
  assert.equal(await stopped.stop(), 130, stopped.said.errors)
  assert.deepEqual([left(), readdirSync(join(root, 'studio/check'))], [[], []])
})
