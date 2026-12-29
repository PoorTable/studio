import { SandboxManager } from '@anthropic-ai/sandbox-runtime'
import { fork, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtempDisposable } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { setTimeout as wait } from 'node:timers/promises'
import { beside } from './beside.ts'
import { endJob, markJob, processesOf } from './mac-jobs.ts'
import { allowBrowser, allowServer } from './mac-rules.ts'
import { allowOwnServers, takenPorts } from './own-servers.ts'
import { isInside, nodePaths } from './paths.ts'
import { defaultPrivateRoots, literal, RELAY, toSandboxConfig, type FullPolicy, type Policy, type Served } from './policy.ts'
import { shellQuote } from './quote.ts'
import { refusalList, type Refusal } from './refusals.ts'
import { signal } from './signal.ts'
import { withVariables } from './variables.ts'
import type { Watched } from './watch.ts'

export interface ConfinedProcess {
  pid: number
  stdin: Writable
  stdout: Readable
  stderr: Readable
  exited: Promise<{ code: number | null; signal: string | null }>
  /** Ends the process and everything it started. */
  stop(): Promise<void>
}

export interface Boundary {
  /**
   * `env` counts only inside the limits. `job` is a unique name for what this starts, from a caller that ends
   * the job itself when Studio is killed. Without one, a small process next to the job does that.
   */
  start(command: string[], env: Record<string, string>, job?: string): Promise<ConfinedProcess>
  refusals(): Refusal[]
  /** Stops every process, then lifts the limits. */
  close(): Promise<void>
}

const GRACE_MS = 5000

/**
 * The sandbox package holds one set of limits per process, so only one boundary can be open.
 * `runConfined` and `serveConfined` use a process of their own for each command.
 */
let isOpen = false

/** Says what keeps this computer from confining an agent. No problems means it can. */
export async function checkBoundary(): Promise<{ problems: string[]; warnings: string[] }> {
  if (!SandboxManager.isSupportedPlatform()) {
    return { problems: ["This system can't confine agents. Studio needs macOS, Linux or WSL2."], warnings: [] }
  }
  const { errors, warnings } = await SandboxManager.checkDependenciesAsync()
  const problems = [...errors]
  if (problems.length > 0 && process.platform === 'linux') {
    problems.push('To install what is missing: sudo apt-get install bubblewrap socat ripgrep')
  }
  if (problems.length === 0 && !isOpen) problems.push(...await tryOut())
  return { problems, warnings }
}

/** Runs a harmless program inside the limits. Some systems have all the tools and still forbid what they do. */
async function tryOut(): Promise<string[]> {
  await using folder = await mkdtempDisposable(join(tmpdir(), 'studio-check-'))
  const boundary = await openBoundary({
    workingCopy: folder.path, agentHome: folder.path, tempDir: folder.path, readable: [], hosts: [], localPorts: [],
  })
  try {
    const job = randomUUID()
    const { pid, stdin, stdout, stderr, exited } = await boundary.start(['cat'], {}, job)
    const said = text(stderr)
    stdin.on('error', () => {}).write('hello') // It may have ended already.
    await Promise.race([once(stdout, 'data'), exited])
    const own = process.platform === 'darwin' ? await processesOf(job, [pid, process.pid]) : [pid]
    stdin.end()
    if ((await exited).code !== 0) {
      return [`The sandbox can't start on this computer. It said: ${(await said).trim()}`, ...(process.platform === 'linux' ? ["On Ubuntu, AppArmor's rules cause this. docs/linux.md says how to allow it."] : [])]
    }
    return own.join() === String(pid) ? [] : ["Studio can't tell an agent's programs from yours on this version of macOS, so it couldn't stop them."]
  } finally {
    await boundary.close()
  }
}

/** Sets the limits for one job. Always `close()` it. `onRefusal` hears of each refusal once, as it happens. */
export async function openBoundary(requested: Policy & { serves?: Served }, onRefusal?: (refusal: Refusal) => void): Promise<Boundary> {
  if (isOpen) throw new Error('Another job is already running.')
  isOpen = true
  try {
    return await open(withRealPaths(requested), onRefusal)
  } catch (error) {
    await SandboxManager.reset().catch(() => {})
    isOpen = false
    throw error
  }
}

async function open(policy: FullPolicy, onRefusal?: (refusal: Refusal) => void): Promise<Boundary> {
  const { workingCopy, agentHome, tempDir, serves } = policy
  const refused = refusalList(onRefusal)

  const store = SandboxManager.getSandboxViolationStore()
  store.clear()
  const unsubscribe = store.subscribe((violations) => {
    for (const { line, timestamp } of violations) {
      const path = /deny\S*\s+file-\S+\s+(.+)$/.exec(line)?.[1]
      if (path) refused.add('file', path, timestamp.toISOString())
    }
  })
  const { filesystem, ...config } = toSandboxConfig(policy)
  // The package reports refused files on Linux through the temp folder, which is closed to jobs. It
  // would only add a line about that to what every job prints.
  const reportsFiles = process.platform === 'darwin'
  await SandboxManager.initialize({ ...config, filesystem }, async ({ host, port }) => {
    refused.add('network', port === undefined ? host : `${host}:${port}`)
    return false
  }, reportsFiles)
  // Linux jobs reach the network through these files in the temp folder, which is closed to them.
  const sockets = [SandboxManager.getLinuxHttpSocketPath(), SandboxManager.getLinuxSocksSocketPath()].filter((path) => path !== undefined)
  const withSockets = { filesystem: { ...filesystem, allowRead: [...filesystem.allowRead ?? [], ...literal(sockets)] } }

  const running = new Set<ConfinedProcess>()
  let closing: Promise<void> | undefined
  const assertOpen = () => {
    if (closing) throw new Error('This boundary is closed, so nothing can start in it.')
  }

  return {
    async start(command, env, name) {
      const job = name ?? randomUUID()
      assertOpen()
      // The sandbox sets these itself, so ours go inside it.
      const inside = ['env', '-u', 'JAVA_TOOL_OPTIONS', `TMPDIR=${tempDir}`]
      // On Linux every job has a network of its own, without the ports of this computer.
      if (process.platform === 'linux' && (policy.localPorts.length > 0 || serves)) inside.push(real(process.execPath), RELAY, policy.localPorts.join())
      const inner = withVariables(command, env)
      let line = await SandboxManager.wrapWithSandbox(shellQuote([...inside, ...inner.command]), '/bin/bash', withSockets)
      if (process.platform === 'darwin') {
        line = markJob(line, job)
        // On Linux a job can do all this anyway, in its own network. What comes last here comes first in the rules.
        if (serves) line = allowServer(line, serves.port)
        if (policy.ownServers) line = allowOwnServers(line, await takenPorts())
        if (policy.browser) line = allowBrowser(line)
      }
      assertOpen()
      const watcher = name === undefined ? watch(job) : undefined
      const child = spawn(line, {
        shell: '/bin/bash',
        detached: true,
        cwd: workingCopy,
        env: {
          ...inner.wrapped,
          PATH: jobPath(process.env.PATH ?? '/usr/bin:/bin', policy),
          LANG: process.env.LANG ?? 'C.UTF-8',
          HOME: agentHome,
          NODE_USE_ENV_PROXY: '1',
          ...(serves?.door && { STUDIO_DOOR: [serves.port, serves.door.port, serves.door.password].join(':') }),
        },
      })
      const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
        child.once('exit', (code, signal) => resolve({ code, signal }))
      })
      const started = new Promise<void>((resolve, reject) => {
        child.once('spawn', resolve)
        child.once('error', reject)
      })
      started.catch(() => watcher?.end())
      if (child.pid) watcher?.started(child.pid)
      const confined: ConfinedProcess = {
        pid: child.pid!,
        stdin: child.stdin,
        stdout: child.stdout,
        stderr: child.stderr,
        exited,
        async stop() {
          try {
            if (!child.pid) return
            if (process.platform !== 'darwin') return await stopGroup(child.pid)
            // The program we started may not be in its sandbox yet. Until we've seen it end, its group is surely its own.
            const signalOwn = (name: NodeJS.Signals) => child.exitCode === null && child.signalCode === null && signal(-child.pid!, name)
            signalOwn('SIGTERM')
            await endJob(job, GRACE_MS).finally(() => signalOwn('SIGKILL'))
          } finally {
            watcher?.end()
            SandboxManager.cleanupAfterCommand()
            running.delete(confined)
          }
        },
      }
      running.add(confined)
      await started
      return confined
    },
    refusals: refused.all,
    close: () => (closing ??= close()),
  }

  async function close() {
    const ends = await Promise.allSettled([...running].map((child) => child.stop()))
    unsubscribe()
    try {
      await SandboxManager.reset()
    } finally {
      isOpen = false
    }
    for (const end of ends) if (end.status === 'rejected') throw end.reason
  }
}

/** Has a process of its own end the job in case this one is killed. */
function watch(job: string): { started(group: number): void; end(): void } {
  const watcher = fork(beside('watch'), { detached: true, cwd: import.meta.dirname, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
  watcher.on('error', () => {}) // The job can do without it.
  const tell = (watched: Watched) => { if (watcher.connected) watcher.send(watched, () => {}) }
  tell({ job })
  watcher.unref()
  watcher.channel?.unref()
  return { started: (group) => tell({ job, group }), end: () => void watcher.kill('SIGKILL') }
}

/** macOS links `/tmp` and `/var` elsewhere, and the limits apply to where a folder really is. */
function withRealPaths(policy: Policy & { serves?: Served }): FullPolicy {
  return {
    ...policy,
    workingCopy: real(policy.workingCopy),
    agentHome: real(policy.agentHome),
    tempDir: real(policy.tempDir),
    readable: [...policy.readable, ...nodePaths(real(process.execPath), homedir()), ...appleToolList()].map(real),
    privateRoots: policy.privateRoots?.map(real) ?? defaultPrivateRoots(homedir(), process.platform),
  }
}

/** Apple's `git` and `python3` find the real program in this file. Without it, every call takes a second longer. */
function appleToolList(): string[] {
  const file = join(tmpdir(), 'xcrun_db')
  return process.platform === 'darwin' && existsSync(file) ? [file] : []
}

const real = (path: string) => realpathSync.native(path)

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
function jobPath(path: string, { workingCopy, agentHome, tempDir, readable, privateRoots }: FullPolicy): string {
  const folders = [dirname(process.execPath), ...path.split(':')]
    .filter((folder) => isAbsolute(folder) && existsSync(folder))
    .map(real)
    .filter((folder) => !isInside(folder, [workingCopy, agentHome, tempDir]))
    .filter((folder) => !isInside(folder, privateRoots) || isInside(folder, readable))
  return [...new Set(folders)].join(':')
}

/** Asks a process group to end, then ends it. On Linux, that ends the whole sandbox. */
async function stopGroup(group: number): Promise<void> {
  if (!signal(-group, 'SIGTERM')) return
  const deadline = performance.now() + GRACE_MS
  while (performance.now() < deadline) {
    await wait(50)
    if (!signal(-group, 0)) return
  }
  signal(-group, 'SIGKILL')
}
