import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { join, resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import type { TestContext } from 'node:test'
import type { Step } from '../../agents/test/fake-agent.ts'
import { repository } from '../../agents/test/fixture.ts'
import { tempFolder } from '../../boundary/test/helpers.ts'
import type { PageApp } from '../../page/browser/types.ts'
import { cookieIn, secretIn, send } from '../../page/test/fixture.ts'

const MAIN = join(repository, 'packages/cli/src/main.ts')

export const KEY = { DEEPSEEK_API_KEY: 'sk-test-12345' }
export const DEEPSEEK = ['doctor', 'deepseek', '--pass-env', 'DEEPSEEK_API_KEY']
/** An `opencode` for tests in which it should never start. */
export const NEVER_STARTED = { opencode: 'echo x >> "$HOME/starts"' }

/** The lines of a shell script. It may put files of its own next to it, in `bin`. */
type Program = string | ((bin: string) => string)

/** A computer of its own: programs on PATH, and Studio's folder. */
export function computer(t: TestContext, programs: Record<string, Program> = {}, root = tempFolder(t)) {
  const bin = join(root, 'bin')
  mkdirSync(bin)
  for (const [name, script] of Object.entries(programs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${typeof script === 'string' ? script : script(bin)}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const home = join(root, 'studio')
  const start = (args: string[], env: Record<string, string> = {}, cwd?: string) => spawn(process.execPath, [MAIN, ...args], {
    cwd,
    env: { PATH: `${bin}:${resolve(process.execPath, '..')}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, STUDIO_HOME: home, STUDIO_APPS: join(root, 'apps'), ...env },
  })
  const studio = async (args: string[], { input = '', env = {}, cwd }: { input?: string; env?: Record<string, string>; cwd?: string } = {}) => {
    const child = start(args, env, cwd)
    child.stdin.end(input)
    const [stdout, stderr, code] = await Promise.all([text(child.stdout), text(child.stderr), new Promise<number | null>((done) => child.on('exit', done))])
    return { stdout, stderr, code }
  }
  const agentStarts = (id: string) => {
    const log = join(home, 'agents', id, 'starts')
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0
  }
  return { root, home, start, studio, agentStarts }
}

/** A program that is really the fake agent. A job can read only the program's own folder, so all of it is there. */
export function fakeAgent(name: 'opencode' | 'codex-acp', script: Step[] | Record<string, Step[]> | ((folder: string) => Step[])): Record<string, Program> {
  return {
    [name](bin: string) {
      const folder = join(bin, 'agent')
      cpSync(join(repository, 'packages/agents/test/fake-agent.ts'), join(folder, 'fake-agent.ts'))
      for (const needed of ['@agentclientprotocol/sdk', 'zod']) cpSync(join(repository, 'node_modules', needed), join(folder, 'node_modules', needed), { recursive: true })
      writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
      writeFileSync(join(folder, 'script.json'), JSON.stringify(typeof script === 'function' ? script(folder) : script))
      return `echo x >> "$HOME/starts"\nFAKE_MODELS=deepseek/deepseek-v4-pro,lmstudio/pretend FAKE_SCRIPT="$(cat '${folder}/script.json')" exec node '${folder}/fake-agent.ts'`
    },
  }
}

export const ADDRESS = /http:\/\/127\.0\.0\.1:\d+\/\?key=\S+/g

/** A Studio that goes on until it's stopped. */
export function started(t: TestContext, child: ChildProcess) {
  t.after(() => child.kill('SIGKILL'))
  const said = { out: '', errors: '' }
  child.stdout!.setEncoding('utf8').on('data', (text: string) => { said.out += text })
  child.stderr!.setEncoding('utf8').on('data', (text: string) => { said.errors += text })
  const ended = new Promise<number | null>((done) => child.on('exit', done))
  return {
    said, ended,
    says: (words: RegExp, timeout = 20_000) => t.waitFor(() => assert.match(said.out, words, said.errors), { timeout }),
    addresses: (): string[] => said.out.match(ADDRESS) ?? [],
    stop: () => (child.kill('SIGINT'), ended),
  }
}

/** What the page does after it was opened. */
export async function visit(address: string) {
  const { port, pathname, search, origin } = new URL(address)
  const opened = await send(Number(port), 'GET', pathname + search, { 'sec-fetch-site': 'none' })
  const own = { cookie: cookieIn(opened), 'studio-secret': secretIn(opened), 'sec-fetch-site': 'same-origin' }
  return {
    status: opened.status, origin, own,
    raw: (path: string) => send(Number(port), 'GET', path, own),
    get: async (path: string) => JSON.parse((await send(Number(port), 'GET', path, own)).text),
    post: (path: string, body: unknown) => send(Number(port), 'POST', path, { ...own, origin, 'content-type': 'application/json' }, JSON.stringify(body)),
  }
}

/** One app, as the page sees it and acts on it. */
export function appOn(page: Awaited<ReturnType<typeof visit>>, id: string) {
  return {
    act: async (action: object) => assert.equal((await page.post(`/api/apps/${id}/act`, action)).status, 204),
    state: () => new Promise<PageApp>((resolve, reject) => {
      const request = get(`${page.origin}/api/events?app=${id}`, { headers: page.own, agent: false }, async (response) => {
        let text = ''
        for await (const part of response.setEncoding('utf8')) {
          text += part
          const found = /^event: app\ndata: (.*)\n\n/m.exec(text)
          if (found) return resolve(JSON.parse(found[1]!))
        }
      })
      request.on('error', reject)
    }),
  }
}
