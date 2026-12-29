import { SandboxManager } from '@anthropic-ai/sandbox-runtime'
import { execFile, spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtempDisposable } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { allowBrowser, allowServer } from './mac-rules.ts'
import { allowOwnServers, takenPorts } from './own-servers.ts'
import { isInside, nodePaths } from './paths.ts'
import { defaultPrivateRoots, literal, RELAY, toSandboxConfig, type FullPolicy, type Policy, type Served } from './policy.ts'
import { shellQuote } from './quote.ts'
import { refusalList, type Refusal } from './refusals.ts'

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
  if (problems.length === 0 && process.platform === 'linux' && !isOpen) problems.push(...await tryOut())
  return { problems, warnings }
}

/** Runs a harmless program inside the limits. Some systems have all the tools and still forbid what they do. */
async function tryOut(): Promise<string[]> {
  await using folder = await mkdtempDisposable(join(tmpdir(), 'studio-check-'))
  const boundary = await openBoundary({
    workingCopy: folder.path, agentHome: folder.path, tempDir: folder.path, readable: [], hosts: [], localPorts: [],
  })
  try {
    const { exited, stderr } = await boundary.start(['true'], {})
    const [{ code }, said] = await Promise.all([exited, text(stderr)])
    if (code === 0) return []
    return [`The sandbox can't start on this computer. It said: ${said.trim()}`, "On Ubuntu, AppArmor's rules cause this. docs/linux.md says how to allow it."]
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
  const openedAt = Date.now()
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
    async start(command, env) {
      assertOpen()
      // The sandbox sets these itself, so ours go inside it.
      const inside = ['env', '-u', 'JAVA_TOOL_OPTIONS', `TMPDIR=${tempDir}`]
      // On Linux every job has a network of its own, without the ports of this computer.
      if (process.platform === 'linux' && (policy.localPorts.length > 0 || serves)) inside.push(real(process.execPath), RELAY, policy.localPorts.join())
      let line = await SandboxManager.wrapWithSandbox(shellQuote([...inside, ...command]), '/bin/bash', withSockets)
      // On Linux a job can do all this anyway, in its own network.
      if (process.platform === 'darwin') {
        if (policy.ownServers) line = allowOwnServers(line, await takenPorts())
        if (serves) line = allowServer(line, serves.port)
        if (policy.browser) line = allowBrowser(line)
      }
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
      const confined: ConfinedProcess = {
        stdin: child.stdin,
        stdout: child.stdout,
        stderr: child.stderr,
        exited,
        async stop() {
          if (child.pid) await stopGroup(child.pid)
          await stopStragglers([workingCopy, agentHome, tempDir], openedAt)
          SandboxManager.cleanupAfterCommand()
          running.delete(confined)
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
 *
 * People may work in the same folder, so this spares whatever is older than the job or runs in a
 * terminal. A job can't get a terminal.
 */
async function stopStragglers(folders: string[], since: number): Promise<void> {
  if (process.platform !== 'darwin') return
  for (let round = 0; round < 5; round++) {
    const found = await withoutTerminal(await processesIn(folders), since)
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
  const { stdout: listing } = await promisify(execFile)('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-u', String(process.getuid!()), '-Fpn'],
    // Without a UTF-8 locale it prints é as \xc3\xa9.
    { maxBuffer: 64 * 1024 * 1024, env: { LC_ALL: 'en_US.UTF-8' } })
    // It exits with 1 when it can't look at some process, and still prints the rest.
    .catch((error: { stdout: string }) => error)
  const found: number[] = []
  let pid = 0
  for (const line of listing.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    const folder = line.startsWith('n') ? line.slice(1) : undefined
    if (folder && pid !== process.pid && isInside(folder, folders)) found.push(pid)
  }
  return found
}

/** Those of these processes that have no terminal and started since then. */
async function withoutTerminal(pids: number[], since: number): Promise<number[]> {
  if (pids.length === 0) return []
  const { stdout: listing } = await promisify(execFile)('/bin/ps', ['-o', 'pid=,tty=,lstart=', '-p', pids.join()], { env: { LC_ALL: 'C', TZ: 'UTC' } })
    // It exits with 1 when one of them has ended.
    .catch((error: { stdout: string }) => error)
  // 41502 ??  Tue Dec 29 10:43:02 2026
  return listing.split('\n').flatMap((line) => {
    const [, pid, terminal, started] = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line) ?? []
    return terminal === '??' && Date.parse(`${started} UTC`) >= Math.floor(since / 1000) * 1000 ? [Number(pid)] : []
  })
}
