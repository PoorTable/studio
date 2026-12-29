import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { missingBrowser } from '../src/checks/browser.ts'
import { write } from './project.ts'

test('says how to get the browser, unless the right one is complete', (t) => {
  const [browsers, project] = [tempFolder(t), tempFolder(t)]
  assert.match(missingBrowser(undefined, join(browsers, 'none'))!, /about 90 MB\. Get it with: npx playwright@1\.66\.1 install chromium-headless-shell$/)
  write(browsers, { 'chromium_headless_shell-7/chrome': '' })
  assert.ok(missingBrowser(undefined, browsers), 'the download was cut off')
  write(browsers, { 'chromium_headless_shell-7/INSTALLATION_COMPLETE': '' })
  assert.equal(missingBrowser(undefined, browsers), null)
  assert.equal(missingBrowser(project, browsers), null)

  const packages = (revision: string) => write(project, {
    'node_modules/playwright-core/package.json': '{"version":"1.50.0"}',
    'node_modules/playwright-core/browsers.json': JSON.stringify({ browsers: [{ name: 'chromium', revision: '1' }, { name: 'chromium-headless-shell', revision }] }),
  })
  packages('8')
  assert.match(missingBrowser(project, browsers)!, /npx playwright@1\.50\.0 install/)
  packages('7')
  assert.equal(missingBrowser(project, browsers), null)
})
