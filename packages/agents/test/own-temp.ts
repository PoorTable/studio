import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'

/**
 * Gives a test file a temporary folder of its own, and checks that Studio's folders are gone at the end.
 * Test files run at the same time, so in the shared one they would see each other's.
 */
export function ownTempFolder() {
  const shared = process.env.TMPDIR
  const own = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-test-')))
  process.env.TMPDIR = own
  const studioFolders = () => readdirSync(own).filter((name) => /^studio-(fit|job)-/.test(name))
  after(() => {
    const left = studioFolders()
    rmSync(own, { recursive: true, force: true })
    if (shared === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = shared
    assert.deepEqual(left, [], 'a temporary folder was left behind')
  })
  return { studioFolders }
}
