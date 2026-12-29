import type { SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beside } from './beside.ts'
import type { Door } from './door.ts'
import { around } from './paths.ts'

/** What one job may touch. Paths are absolute. */
export interface Policy {
  /** Read and write, except `.git`, which is read only. */
  workingCopy: string
  /** Read and write. Becomes HOME. */
  agentHome: string
  /** Read and write. Becomes TMPDIR. */
  tempDir: string
  /** Extra read-only paths inside private folders, such as the agent's own program. Node is always readable. */
  readable: string[]
  /** Hosts with a port: `api.deepseek.com:443`. */
  hosts: string[]
  /** Servers on this computer, such as 11434 for Ollama. */
  localPorts: number[]
  /** Lets the job run servers of its own on this computer and connect to them. Takes macOS about five seconds. */
  ownServers?: boolean
  /** Lets the job run Playwright's own headless Chromium. Chromium's sandbox can't work inside this one, so it needs `--no-sandbox`. */
  browser?: boolean
  /** Unreadable unless listed above. Defaults to `defaultPrivateRoots()`. */
  privateRoots?: string[]
}

export type FullPolicy = Policy & { privateRoots: string[]; serves?: Served }

/** A server in the job that this computer's browser can open. `serveConfined` sets it up. */
export interface Served {
  port: number
  /** On Linux, how the relay inside lets the browser in. */
  door?: Pick<Door, 'port' | 'password'>
}

/** Folders that hold people's own files: home folders, attached drives and what other programs keep in the temp folders. */
export function defaultPrivateRoots(home: string, platform: NodeJS.Platform): string[] {
  const parent = dirname(home)
  const homes = parent === '/' ? home : parent
  return [homes, ...(platform === 'darwin'
    ? ['/Volumes', '/private/tmp', '/private/var/tmp', '/private/var/folders']
    : ['/mnt', '/media', '/tmp', '/var/tmp', '/run/user'])]
}

/** The sandbox package lets every job write here, so jobs could leave files for each other. */
const SHARED_TEMP = '/tmp/claude'

/**
 * macOS lets a job delete its own folder and put a link there, which would open the link's target
 * to the next job. A folder that holds a write-protected name can't be deleted or moved. The name
 * doesn't have to exist. `.git` does this for the working copy, and Linux doesn't need it.
 */
const PIN = '.studio-boundary'

/** On Linux every command starts through this program, also when Studio itself is in a private folder. */
const LINUX_HELPER = join(dirname(fileURLToPath(import.meta.resolve('@anthropic-ai/sandbox-runtime'))), '../vendor/seccomp')

/** Runs inside Linux jobs that may reach a port of this computer, or that serve one. */
export const RELAY = beside('relay')
const USED_BY_RELAY = beside('both-ways')

export function toSandboxConfig(policy: FullPolicy, platform: NodeJS.Platform = process.platform): SandboxRuntimeConfig {
  const { workingCopy, agentHome, tempDir, readable, hosts, localPorts, serves } = policy
  // Linux hides a folder by mounting over it, which needs the folder to be there.
  const privateRoots = policy.privateRoots.filter((path) => platform !== 'linux' || existsSync(path))
  const own = [workingCopy, agentHome, tempDir]
  const reachable = [...localPorts, ...(serves?.door ? [serves.door.port] : [])]
  const onlyHere = platform === 'darwin'
    ? { readable: [], protected: [`/private${SHARED_TEMP}`, join(agentHome, PIN), join(tempDir, PIN)] }
    : { readable: [LINUX_HELPER, RELAY, USED_BY_RELAY], protected: [] }
  return {
    network: {
      allowedDomains: [...hosts, ...reachable.map((port) => `127.0.0.1:${port}`)],
      deniedDomains: [],
      allowLocalPorts: localPorts,
    },
    filesystem: {
      denyRead: literal(privateRoots),
      allowRead: literal([...own, ...(platform === 'linux' ? readable.flatMap((path) => around(path, own)) : readable), ...onlyHere.readable]),
      allowWrite: literal(own),
      denyWrite: literal([join(workingCopy, '.git'), SHARED_TEMP, ...onlyHere.protected]),
    },
    // On Linux the sandbox package opens this folder again for every job, unless it holds "credentials".
    ...(platform === 'linux' && { credentials: { files: [{ path: SHARED_TEMP, mode: 'deny' as const }] } }),
  }
}

/** Marks paths as plain names. Otherwise a folder called `[app]` would be read as a pattern. */
export function literal(paths: string[]): { path: string; literal: true }[] {
  return paths.map((path) => ({ path, literal: true }))
}
