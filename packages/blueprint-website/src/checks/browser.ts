import { existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pictureName, type BrowserOrder, type BrowserResult } from '../../inside/results.ts'
import type { ReadTest } from '../../inside/read-tests.ts'
import { STARTER } from '../starter.ts'
import { readBytes } from './result.ts'
import { programIn, runIn, type Room } from './rooms.ts'
import type { Site } from './site.ts'

const TIME_LIMIT_MS = 10 * 60_000
const LARGEST_FILE = 50_000_000
const SYSTEMS_CACHE = process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache')
/** Where Playwright keeps its own browsers. */
export const BROWSERS = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(SYSTEMS_CACHE, 'ms-playwright')

/** Playwright in new projects, and the browser that belongs to it. */
const VERSION = (JSON.parse(readFileSync(join(STARTER, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> }).devDependencies['@playwright/test']!
export const REVISION = '1260'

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

/** Playwright matches against the project, the file and the titles, with a space between them. A title may have a › of its own. */
export const pattern = ({ file, title }: Pick<ReadTest, 'file' | 'title'>) => `${file.split('/').at(-1)!} ${title}`.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replaceAll(' › ', ' (?:› )?')

/** Throws when the browser is missing, before anything runs, because no change to the project could help. */
export async function assertBrowser(copy: string): Promise<void> {
  const list = await readBytes(programIn(copy, 'playwright-core/browsers.json'), 1_000_000)
  if (!list) throw new Error('The copy to check has no installed packages.')
  const { browsers } = JSON.parse(list.toString('utf8')) as { browsers: { name: string; revision: string }[] }
  const problem = browserProblem(browsers.find(({ name }) => name === 'chromium-headless-shell')?.revision)
  if (problem) throw new Error(problem)
}

/** Gets the browser from Playwright's own site into Playwright's own folder, where other projects find it as well. */
export const GET_BROWSER = {
  command: ['npx', '--yes', `playwright@${VERSION}`, 'install', 'chromium-headless-shell'],
  folder: BROWSERS,
  /** In millions of bytes: to download, and on the disk. */
  size: [90, 210],
}

/** Why the checks can't use a browser on this computer, and what to do about it. Without a revision, for new projects. */
export function browserProblem(revision = REVISION): string | null {
  if (/^\d+$/.test(revision) && existsSync(join(BROWSERS, `chromium_headless_shell-${revision}`, 'INSTALLATION_COMPLETE'))) return null
  return `The checks need Playwright's own browser, a download of about 90 MB, and this computer doesn't have the right version. Install it under Models in Studio, or run ${GET_BROWSER.command.join(' ')}. Then try again.`
}
