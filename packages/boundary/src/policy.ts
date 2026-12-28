import type { SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** What one job may touch. Paths are absolute. */
export interface Policy {
  /** Read and write, except `.git`, which is read only. */
  workingCopy: string
  /** Read and write. Becomes HOME. */
  agentHome: string
  /** Read and write. Becomes TMPDIR. */
  tempDir: string
  /** Extra read-only paths inside private folders, such as the agent's own program. */
  readable: string[]
  /** Hosts with a port: `api.deepseek.com:443`. */
  hosts: string[]
  /** Servers on this computer, such as 11434 for Ollama. */
  localPorts: number[]
  /** Unreadable unless listed above. Defaults to `defaultPrivateRoots()`. */
  privateRoots?: string[]
}

/** Folders that hold people's own files: home folders and attached drives. */
export function defaultPrivateRoots(home: string, platform: NodeJS.Platform): string[] {
  const parent = dirname(home)
  const homes = parent === '/' ? home : parent
  return [homes, ...(platform === 'darwin' ? ['/Volumes'] : ['/mnt', '/media'])]
}

/** The sandbox package lets every job write here, so jobs could leave files for each other. */
const SHARED_TEMP = '/tmp/claude'

export function toSandboxConfig(policy: Policy, platform: NodeJS.Platform = process.platform): SandboxRuntimeConfig {
  const { workingCopy, agentHome, tempDir, readable, hosts, localPorts } = policy
  let privateRoots = policy.privateRoots ?? defaultPrivateRoots(homedir(), platform)
  // Linux hides a folder by mounting over it, which needs the folder to be there.
  if (platform === 'linux') privateRoots = privateRoots.filter((path) => existsSync(path))
  const own = [workingCopy, agentHome, tempDir]
  return {
    network: {
      allowedDomains: [...hosts, ...localPorts.map((port) => `127.0.0.1:${port}`)],
      deniedDomains: [],
      allowLocalPorts: localPorts,
    },
    filesystem: {
      denyRead: literal(privateRoots),
      allowRead: literal([...own, ...readable]),
      allowWrite: literal(own),
      denyWrite: literal([join(workingCopy, '.git'), SHARED_TEMP, ...(platform === 'darwin' ? [`/private${SHARED_TEMP}`] : [])]),
    },
  }
}

/** Marks paths as plain names. Otherwise a folder called `[app]` would be read as a pattern. */
function literal(paths: string[]): { path: string; literal: true }[] {
  return paths.map((path) => ({ path, literal: true }))
}
