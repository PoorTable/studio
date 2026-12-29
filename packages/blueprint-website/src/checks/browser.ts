import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { cp, mkdir, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pictureName, type BrowserOrder, type BrowserResult } from '../../inside/results.ts'
import type { ReadTest } from '../../inside/read-tests.ts'
import { readBytes } from './result.ts'
import { STARTER } from '../starter.ts'
import { programIn, runIn, type Room } from './rooms.ts'
import type { Site } from './site.ts'

const TIME_LIMIT_MS = 10 * 60_000
const LARGEST_FILE = 50_000_000
const SYSTEMS_CACHE = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache')
/** Where Playwright keeps its own browsers. */
export const BROWSERS = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(SYSTEMS_CACHE, 'ms-playwright')

export interface Ran {
  /** Undefined when no trustworthy result came back. */
  result: BrowserResult | undefined
  /** Whether the program that runs the tests said that all went well. */
  passed: boolean
  timedOut: boolean
  /** The end of what it printed. Untrusted. */
  output: string
  /** The picture or the recording of a test, if there is one. Untrusted. */
  file(kind: 'png' | 'webm', project: string, test: { file: string; title: string }): Promise<Buffer | undefined>
}

/** Runs tests in Playwright's own browser, next to the site and in limits of their own. */
export async function runBrowser(copy: string, room: Room, site: Site, { tests, ...order }: Omit<BrowserOrder, 'tests'> & { tests: ReadTest[] }, signal: AbortSignal): Promise<Ran> {
  const [support, inside, pictures] = [join(room.folder, 'tests/support'), join(room.folder, '.studio'), join(room.policy.tempDir, 'pictures')]
  await rename(join(support, 'index.ts'), join(support, 'project.ts'))
  await Promise.all([
    cp(join(inside, 'support.ts'), join(support, 'index.ts')), cp(join(inside, 'pages.spec.ts'), join(room.folder, 'tests/pages.spec.ts')), mkdir(pictures),
    writeFile(join(inside, 'order.json'), JSON.stringify({ ...order, tests: tests.map(pattern) } satisfies BrowserOrder)),
  ])
  const policy = { ...room.policy, agentHome: join(site.database, '..'), readable: [...room.policy.readable, BROWSERS], localPorts: [site.port], browser: true }
  const { code, timedOut, output, result } = await runIn({ ...room, policy }, ['node', '--disable-sigusr1', programIn(copy, '@playwright/test/cli.js'), 'test', '--config', '.studio/browser.config.ts'], {
    env: { HOME: room.policy.agentHome, DATABASE_FILE: site.database, STUDIO_SITE: `http://127.0.0.1:${site.port}`, PLAYWRIGHT_BROWSERS_PATH: BROWSERS }, timeLimitMs: TIME_LIMIT_MS, signal,
  })
  return {
    result: result as BrowserResult | undefined, passed: code === 0, timedOut, output,
    file: (kind, project, { file, title }) => readBytes(join(pictures, `${pictureName(project, file, title)}.${kind}`), LARGEST_FILE),
  }
}

/** Playwright matches against the project, the file and the titles, with a space between them. */
const pattern = ({ file, title }: ReadTest) => [file.split('/').at(-1)!, ...title.split(' › ')].join(' ').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

const SHELL = 'chromium_headless_shell-'

/** Says how to get the browser when it isn't there, or null. Each version of Playwright needs its own, and a project says which. */
export function missingBrowser(project?: string, browsers = BROWSERS): string | null {
  const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
  let [version, revision]: [string, string] = [read(join(STARTER, 'package.json')).devDependencies['@playwright/test'], '']
  const own = project && join(project, 'node_modules/playwright-core')
  if (own && existsSync(join(own, 'browsers.json'))) {
    version = read(join(own, 'package.json')).version
    revision = read(join(own, 'browsers.json')).browsers.find(({ name }: { name: string }) => name === 'chromium-headless-shell').revision
  }
  const found = existsSync(browsers) ? readdirSync(browsers) : []
  // Playwright adds the file last, so a download that was cut off doesn't count.
  if (found.some((name) => (revision ? name === SHELL + revision : name.startsWith(SHELL)) && existsSync(join(browsers, name, 'INSTALLATION_COMPLETE')))) return null
  return `The checks need a browser of their own, and it isn't installed. It's a download of about 90 MB. Get it with: npx playwright@${version} install chromium-headless-shell`
}

/** Before anything runs, because no change to the project could help. */
export function assertBrowser(project: string): void {
  const missing = missingBrowser(project)
  if (missing) throw new Error(missing)
}
