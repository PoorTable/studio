import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { answerProof, proofAddress } from '../src/proof-files.ts'

function project(t: Parameters<typeof tempFolder>[0]) {
  const folder = join(tempFolder(t), 'about-cat')
  const evidence = join(folder, 'studio/evidence')
  mkdirSync(join(evidence, 'T1'), { recursive: true })
  writeFileSync(join(evidence, 'index.html'), '<p>Report</p>')
  writeFileSync(join(evidence, 'T1/a b.png'), 'picture')
  writeFileSync(join(evidence, 'T1/walk.webm'), '0123456789')
  writeFileSync(join(folder, 'secret.png'), 'secret')
  const app = { id: 'about-cat', name: 'Cat', folder, site: null }
  const get = (address: string, headers: Record<string, string> = {}) => answerProof(new Request(address, { headers }), async () => [app])
  return { evidence, folder, get }
}

test('shows the pages, pictures and recordings of a report, and lets none of them run anything', async (t) => {
  const { get } = project(t)
  const page = await get(proofAddress('about-cat', ['index.html']))
  assert.deepEqual([page.status, page.headers.get('content-type'), await page.text()], [200, 'text/html; charset=utf-8', '<p>Report</p>'])
  const policy = page.headers.get('content-security-policy')!
  assert.match(policy, /default-src 'none'/)
  assert.doesNotMatch(policy, /script-src|connect-src|frame-src/)
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
  const picture = await get(proofAddress('about-cat', ['T1', 'a b.png']))
  assert.deepEqual([picture.status, picture.headers.get('content-type'), await picture.text()], [200, 'image/png', 'picture'])
})

test('a recording comes in the parts that the player asks for', async (t) => {
  const { get } = project(t)
  const address = proofAddress('about-cat', ['T1', 'walk.webm'])
  const part = await get(address, { range: 'bytes=2-4' })
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234'])
  assert.equal(await (await get(address, { range: 'bytes=7-' })).text(), '789')
  assert.equal(await (await get(address, { range: 'bytes=0-999' })).text(), '0123456789')
  assert.equal((await get(address, { range: 'bytes=10-' })).status, 416)
})

test('nothing else of the project or the computer comes out', async (t) => {
  const { evidence, folder, get } = project(t)
  symlinkSync(join(folder, 'secret.png'), join(evidence, 'T1/link.png'))
  symlinkSync(folder, join(evidence, 'T2'))
  mkdirSync(join(evidence, 'T1/folder.png'))
  writeFileSync(join(evidence, 'T1/page.svg'), '<svg/>')
  writeFileSync(join(evidence, 'T1/.hidden.png'), 'x')
  for (const address of [
    'studio-report://app/about-cat/T1/link.png', 'studio-report://app/about-cat/T2/secret.png', 'studio-report://app/about-cat/T1/folder.png', 'studio-report://app/about-cat/T1/page.svg',
    'studio-report://app/about-cat/T1/.hidden.png', 'studio-report://app/about-cat/%2e%2e%2f%2e%2e%2fsecret.png', 'studio-report://app/about-cat/T1/%00.png', 'studio-report://app/about-cat/T1/%ff.png',
    'studio-report://app/about-cat/', 'studio-report://app/other/index.html', 'studio-report://elsewhere/about-cat/index.html', 'studio-report://app/about-cat/T9/none.png',
  ]) assert.equal((await get(address)).status, 404, address)
  assert.equal((await answerProof(new Request(proofAddress('about-cat', ['index.html']), { method: 'POST' }), async () => [])).status, 404)
})
