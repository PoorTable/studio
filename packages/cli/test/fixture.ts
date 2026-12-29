import { spawn } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import type { TestContext } from 'node:test'
import type { Step } from '../../agents/test/fake-agent.ts'

const repository = resolve(import.meta.dirname, '../../..')
const MAIN = join(repository, 'packages/cli/src/main.ts')

export const KEY = { DEEPSEEK_API_KEY: 'sk-test-12345' }
export const DEEPSEEK = ['doctor', 'deepseek', '--pass-env', 'DEEPSEEK_API_KEY']

/** The lines of a shell script. It may put files of its own next to it, in `bin`. */
type Program = string | ((bin: string) => string)

/** A computer of its own: programs on PATH, and Studio's folder. */
export function computer(t: TestContext, programs: Record<string, Program> = {}) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-cli-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  for (const [name, script] of Object.entries(programs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${typeof script === 'string' ? script : script(bin)}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const home = join(root, 'studio')
  const start = (args: string[], env: Record<string, string> = {}) => spawn(process.execPath, [MAIN, ...args], {
    env: { PATH: `${bin}:${resolve(process.execPath, '..')}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, STUDIO_HOME: home, ...env },
  })
  const studio = async (args: string[], { input = '', env = {} }: { input?: string; env?: Record<string, string> } = {}) => {
    const child = start(args, env)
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

/** An `opencode` that is really the fake agent. A job can read only the program's own folder, so all of it is there. */
export function fakeOpencode(script: Step[] | Record<string, Step[]>): { opencode: Program } {
  return {
    opencode(bin) {
      const folder = join(bin, 'agent')
      cpSync(join(repository, 'packages/agents/test/fake-agent.ts'), join(folder, 'fake-agent.ts'))
      for (const name of ['@agentclientprotocol/sdk', 'zod']) cpSync(join(repository, 'node_modules', name), join(folder, 'node_modules', name), { recursive: true })
      writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
      writeFileSync(join(folder, 'script.json'), JSON.stringify(script))
      return `echo x >> "$HOME/starts"\nFAKE_MODELS=deepseek/deepseek-v4-pro FAKE_SCRIPT="$(cat '${folder}/script.json')" exec node '${folder}/fake-agent.ts'`
    },
  }
}
