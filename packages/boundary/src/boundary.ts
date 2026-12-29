import { SandboxManager } from '@anthropic-ai/sandbox-runtime'
import { execFile, spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join, sep } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { allowOwnServers, takenPorts } from './own-servers.ts'
import { defaultPrivateRoots, toSandboxConfig, type Policy } from './policy.ts'
import { shellQuote } from './quote.ts'

/** Something a job tried and wasn't allowed to do. */
export interface Refusal {
  kind: 'network' | 'file' | 'permission'
  target: string
  /** ISO time of the first try. */
  at: string
}

export interface ConfinedProcess {
  stdin: Writable
  stdout: Readable
  stderr: Readable
  exited: Promise<{ code: number | null; signal: string | null }>
  /** Ends the process and everything it started. */
  stop(): Promise<void>
}

export interface Boundary {
  start(command: string[], env: Record<string, string>): Promise<ConfinedProcess>
  refusals(): Refusal[]
  /** Stops every process, then lifts the limits. */
  close(): Promise<void>
}

const GRACE_MS = 5000

/** The sandbox package holds one set of limits per process, so only one boundary can be open. */
let isOpen = false

/** Says whether this computer can confine an agent, and what is missing if it can't. */
export async function checkBoundary(): Promise<{ ok: boolean; problems: string[]; warnings: string[] }> {
  if (!SandboxManager.isSupportedPlatform()) {
    return { ok: false, problems: ["This system can't confine agents. Studio needs macOS, Linux or WSL2."], warnings: [] }
  }
  const { errors, warnings } = await SandboxManager.checkDependenciesAsync()
  const problems = [...errors]
  if (problems.length > 0 && process.platform === 'linux') {
    problems.push('To install what is missing: sudo apt-get install bubblewrap socat ripgrep')
  }
  return { ok: problems.length === 0, problems, warnings }
}

/** Sets the limits for one job. Always `close()` it. */
export async function openBoundary(requested: Policy): Promise<Boundary> {
  if (isOpen) throw new Error('Another job is already running.')
  isOpen = true
  try {
    return await open(withRealPaths(requested))
  } catch (error) {
    await SandboxManager.reset().catch(() => {})
    isOpen = false
    throw error
  }
}

async function open(policy: Policy & { privateRoots: string[] }): Promise<Boundary> {
  const { workingCopy, agentHome, tempDir } = policy
  const refused = new Map<string, Refusal>()
  const record = (kind: Refusal['kind'], target: string, at: Date) => {
    const key = `${kind} ${target}`
    if (!refused.has(key)) refused.set(key, { kind, target, at: at.toISOString() })
  }

  const store = SandboxManager.getSandboxViolationStore()
  store.clear()
  const unsubscribe = store.subscribe((violations) => {
    for (const { line, timestamp } of violations) {
      const path = /deny\S*\s+file-\S+\s+(.+)$/.exec(line)?.[1]
      if (path) record('file', path, timestamp)
    }
  })
  await SandboxManager.initialize(toSandboxConfig(policy), async ({ host, port }) => {
    record('network', port === undefined ? host : `${host}:${port}`, new Date())
    return false
  }, true)

  const running = new Set<ConfinedProcess>()
  let closing: Promise<void> | undefined
  const assertOpen = () => {
    if (closing) throw new Error('This boundary is closed, so nothing can start in it.')
  }

  return {
    async start(command, env) {
      assertOpen()
      // The sandbox sets these itself, so ours go inside it.
      const inside = ['env', '-u', 'JAVA_TOOL_OPTIONS', `TMPDIR=${tempDir}`]
      // On Linux the sandbox has a network of its own, so a local model is only reachable through the proxy.
      if (process.platform === 'linux') inside.push('NO_PROXY=', 'no_proxy=')
      let line = await SandboxManager.wrapWithSandbox(shellQuote([...inside, ...command]), '/bin/bash')
      // On Linux every job has a network of its own, where it can do this anyway.
      if (policy.ownServers && process.platform === 'darwin') line = allowOwnServers(line, await takenPorts())
      assertOpen()
      const child = spawn(line, {
        shell: '/bin/bash',
        detached: true,
        cwd: workingCopy,
        env: {
          PATH: jobPath(process.env.PATH ?? '/usr/bin:/bin', policy),
          LANG: process.env.LANG ?? 'C.UTF-8',
          HOME: agentHome,
          NODE_USE_ENV_PROXY: '1',
          ...env,
        },
      })
      const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
        child.once('exit', (code, signal) => resolve({ code, signal }))
      })
      const started = new Promise<void>((resolve, reject) => {
        child.once('spawn', resolve)
        child.once('error', reject)
      })
      const confined: ConfinedProcess = {
        stdin: child.stdin,
        stdout: child.stdout,
        stderr: child.stderr,
        exited,
        async stop() {
          if (child.pid) await stopGroup(child.pid)
          await stopStragglers([workingCopy, agentHome, tempDir])
          SandboxManager.cleanupAfterCommand()
          running.delete(confined)
        },
      }
      running.add(confined)
      await started
      return confined
    },
    refusals: () => [...refused.values()],
    close: () => (closing ??= close()),
  }

  async function close() {
    try {
      for (const child of running) await child.stop()
    } finally {
      unsubscribe()
      await SandboxManager.reset()
      isOpen = false
    }
  }
}

/** macOS links `/tmp` and `/var` elsewhere, and the limits apply to where a folder really is. */
function withRealPaths(policy: Policy): Policy & { privateRoots: string[] } {
  return {
    ...policy,
    workingCopy: real(policy.workingCopy),
    agentHome: real(policy.agentHome),
    tempDir: real(policy.tempDir),
    readable: [...policy.readable, ...appleToolList()].map(real),
    privateRoots: policy.privateRoots?.map(real) ?? defaultPrivateRoots(homedir(), process.platform),
  }
}

/** Apple's `git` and `python3` find the real program in this file. Without it, every call takes a second longer. */
function appleToolList(): string[] {
  const file = join(tmpdir(), 'xcrun_db')
  return process.platform === 'darwin' && existsSync(file) ? [file] : []
}

const real = (path: string) => realpathSync.native(path)

const isInside = (path: string, folders: string[]) => folders.some((f) => path === f || path.startsWith(f + sep))

/**
 * The PATH for a job. Starts with the Node that runs Studio, because agents are Node programs and a
 * version manager's own `node` may not work inside.
 *
 * Drops folders the job can't read, and replaces links with what they lead to. macOS answers "not
 * permitted" for a link in a private folder instead of "not found", and then the search stops there.
 *
 * Drops folders the job can write to as well. The sandbox package finds `env` through this PATH
 * before the limits apply, so a program planted there would run without them.
 */
function jobPath(path: string, { workingCopy, agentHome, tempDir, readable, privateRoots }: Policy & { privateRoots: string[] }): string {
  const folders = [dirname(process.execPath), ...path.split(':')]
    .filter((folder) => isAbsolute(folder) && existsSync(folder))
    .map(real)
    .filter((folder) => !isInside(folder, [workingCopy, agentHome, tempDir]))
    .filter((folder) => !isInside(folder, privateRoots) || isInside(folder, readable))
  return [...new Set(folders)].join(':')
}

/** Asks a process group to end, then ends it. */
async function stopGroup(group: number): Promise<void> {
  if (!signalGroup(group, 'SIGTERM')) return
  const deadline = performance.now() + GRACE_MS
  while (performance.now() < deadline) {
    await wait(50)
    if (!signalGroup(group, 0)) return
  }
  signalGroup(group, 'SIGKILL')
}

function signalGroup(group: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-group, signal)
    return true
  } catch {
    return false
  }
}

/**
 * Ends processes that left their group, which agents do when they start a server.
 * They're found by the folder they run in. On Linux the sandbox ends them itself.
 */
async function stopStragglers(folders: string[]): Promise<void> {
  if (process.platform !== 'darwin') return
  for (let round = 0; round < 5; round++) {
    const found = await processesIn(folders)
    if (found.length === 0) return
    for (const pid of found) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // It ended by itself.
      }
    }
    await wait(50)
  }
}

async function processesIn(folders: string[]): Promise<number[]> {
  const listing = await new Promise<string>((resolve) => {
    // lsof exits with 1 when it can't look at some process, and still prints the rest.
    execFile('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-u', String(process.getuid!()), '-Fpn'],
      // Without a UTF-8 locale it prints é as \xc3\xa9.
      { maxBuffer: 64 * 1024 * 1024, env: { LC_ALL: 'en_US.UTF-8' } }, (_error, stdout) => resolve(stdout))
  })
  const found: number[] = []
  let pid = 0
  for (const line of listing.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    const folder = line.startsWith('n') ? line.slice(1) : undefined
    if (folder && pid !== process.pid && isInside(folder, folders)) found.push(pid)
  }
  return found
}
