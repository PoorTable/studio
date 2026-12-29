// Instead of Studio's engine: the made-up apps from the page's demo, for `try-app`. It needs no agent and no internet.
import { cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { usualApps } from '../../page/demo/apps.ts'
import { serveSites } from '../../page/demo/site.ts'
import { demoStudio } from '../../page/demo/studio.ts'
import { servePage } from '../../page/src/index.ts'
import type { ToEngine, ToWindow } from '../src/channel.ts'

const apps = process.env.STUDIO_APPS!
const sites = await serveSites()
const studio = demoStudio({
  site: sites.url,
  apps: usualApps(sites.url).map((app) => {
    const folder = join(apps, app.id)
    if (app.id !== 'choir-rota') cpSync(app.folder, folder, { recursive: true })
    return { ...app, folder }
  }),
})
writeFileSync(join(apps, 'plot-diary/studio/evidence/index.html'), `<!doctype html><title>Report</title><style>body{font:18px system-ui;padding:40px}img{width:480px}</style>
<h1>Plot diary: test evidence</h1><script>document.title = 'A script ran'</script><p><a href="./T1/beds-desktop.png">Beds</a> <a href="https://example.com/">Elsewhere</a></p><img src="./T1/beds-desktop.png"><video src="./T1/beds.webm" controls></video>`)

const tell = (message: ToWindow) => process.send!(message)
const page = await servePage(studio, { onNewAddress: (url) => tell({ is: 'address', url }) })
tell({ is: 'address', url: page.url })
process.on('message', (message: ToEngine) => {
  if (message.do === 'stop') process.exit(0)
  tell({ is: 'apps', ask: message.ask, apps: studio.apps().map(({ id }) => studio.app(id)!).map(({ id, name, folder, preview }) => ({ id, name, folder, site: Number(URL.parse(preview ?? '')?.port) || null })) })
})
process.on('disconnect', () => process.exit(0))
