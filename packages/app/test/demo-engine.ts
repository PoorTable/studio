// Instead of Studio's engine: the made-up apps from the page's demo, for `try-app`. It needs no agent and no internet.
import { once } from 'node:events'
import { cpSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { usualApps } from '../../page/demo/apps.ts'
import { UNCHOSEN } from '../../page/demo/content.ts'
import { demoSetup } from '../../page/demo/setup.ts'
import { serveSites, SITE_PAGES } from '../../page/demo/site.ts'
import { demoStudio } from '../../page/demo/studio.ts'
import { servePage } from '../../page/src/index.ts'
import type { ToEngine, ToWindow } from '../src/channel.ts'

const apps = process.env.STUDIO_APPS!
const sites = await serveSites()
/** The demo has all its websites on one port. Generated ones have one each, and start at its root. */
async function siteOf(app: string): Promise<string> {
  const server = createServer(({ url }, response) => {
    const content = SITE_PAGES[`/${app}${url === '/' ? '' : url}`]?.()
    response.writeHead(content === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' }).end(content)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
/** A first start, or a computer where everything is there. */
const isFresh = process.env.STUDIO_DEMO === 'fresh'
const setup = demoSetup({ isFresh })
const studio = demoStudio({
  models: setup.models,
  ...(isFresh && { defaults: UNCHOSEN }),
  site: sites.url,
  apps: isFresh ? [] : await Promise.all(usualApps(sites.url).map(async (app) => {
    const folder = join(apps, app.id)
    if (app.id !== 'choir-rota') cpSync(app.folder, folder, { recursive: true })
    return { ...app, folder, preview: app.preview && await siteOf(app.id) }
  })),
})
if (!isFresh) writeFileSync(join(apps, 'plot-diary/studio/evidence/index.html'), `<!doctype html><title>Report</title><style>body{font:18px system-ui;padding:40px}img{width:480px}</style>
<h1>Plot diary: test evidence</h1><script>document.title = 'A script ran'</script><p><a href="./T1/beds-desktop.png">Beds</a> <a href="https://example.com/">Elsewhere</a></p><img src="./T1/beds-desktop.png"><video src="./T1/beds.webm" controls></video>`)

const tell = (message: ToWindow) => process.send!(message)
const page = await servePage(studio, { setup, onNewAddress: (url) => tell({ is: 'address', url }) })
tell({ is: 'address', url: page.url })
process.on('message', (message: ToEngine) => {
  if (message.do === 'stop') process.exit(0)
  if (message.do === 'use-keys') {
    if (isFresh) setup.setKeys(Object.fromEntries(Object.entries(message.keys).map(([model, { state }]) => [model, state])))
    return tell({ is: 'keys-used', ask: message.ask })
  }
  tell({ is: 'apps', ask: message.ask, apps: studio.apps().map(({ id }) => studio.app(id)!).map(({ id, name, folder, preview }) => ({ id, name, folder, site: Number(URL.parse(preview ?? '')?.port) || null })) })
})
process.on('disconnect', () => process.exit(0))
