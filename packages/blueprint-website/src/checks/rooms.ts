import { runConfined, type Policy } from '@studio/boundary'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { folderIn } from '../project-files.ts'
import { STARTER } from '../starter.ts'
import { openWorkspace } from '../workspace.ts'
import { git, treeOf } from './git.ts'
import { openResult } from './result.ts'

const INSIDE = join(import.meta.dirname, '../../inside')
const FROM_PROJECT = /^(?:src|public|studio|tests\/acceptance)\/|^package(?:-lock)?\.json$/
/** What decides how the checks work. It never comes from the project. */
const FROM_BLUEPRINT = [
  'checks', 'scripts', 'tests/support', 'tests/accessibility.spec.ts', 'tests/appearance.spec.ts', 'eslint.config.js', 'playwright.config.ts', 'tsconfig.json', 'vitest.config.ts',
]

/** A folder with the project's files for one job. No other job writes there. */
export interface Room {
  folder: string
  policy: Policy
  env: Record<string, string>
  result: Awaited<ReturnType<typeof openResult>>
}

export type Rooms = Awaited<ReturnType<typeof openRooms>>

/**
 * Rooms for the jobs of one round. They lie in the copy, so that Node finds the copy's packages, which
 * every job can read and none can change. What is private to a job lies in the temp folder.
 */
export async function openRooms(copy: string) {
  const place = await folderIn(copy, `.studio/checks-${randomUUID()}`)
  const workspace = await openWorkspace()
  const indexes = new Map<string, Promise<{ index: string; files: string }>>()

  /** Git's list of the files of a commit that belong into a room. */
  function filesOf(commit: string) {
    const known = indexes.get(commit) ?? (async () => {
      const index = join(workspace.folder, `index-${randomUUID()}`)
      const [tree] = await Promise.all([treeOf(copy, commit), git(copy, ['read-tree', commit], { index })])
      return { index, files: [...tree].filter(([path, { mode }]) => FROM_PROJECT.test(path) && mode.startsWith('100')).map(([path]) => path).join('\0') }
    })()
    indexes.set(commit, known)
    return known
  }

  return {
    async open(name: string, commit = 'HEAD', more: Partial<Policy> = {}): Promise<Room> {
      const [folder, own] = [join(place, name), join(workspace.folder, name)]
      const [agentHome, tempDir] = [join(own, 'home'), join(own, 'temp')]
      await Promise.all([folder, agentHome, tempDir].map((path) => mkdir(path, { recursive: true, mode: 0o700 })))
      const { index, files } = await filesOf(commit)
      if (files) await git(copy, ['checkout-index', '-z', '--stdin', `--prefix=${folder}/`], { index, input: files })
      await Promise.all([
        ...FROM_BLUEPRINT.map((path) => cp(join(STARTER, path), join(folder, path), { recursive: true })),
        // The published package also holds some of them as JavaScript, for Studio itself.
        cp(INSIDE, join(folder, '.studio'), { recursive: true, filter: (path) => !path.endsWith('.js') }),
      ])
      await cp(join(STARTER, 'next.config.ts'), join(folder, '.studio/project.next.config.ts'))
      await cp(join(INSIDE, 'next.config.ts'), join(folder, 'next.config.ts'))
      const result = await openResult(join(tempDir, 'result'))
      return {
        folder, result,
        policy: { workingCopy: folder, agentHome, tempDir, readable: [copy], hosts: [], localPorts: [], ...more },
        env: { STUDIO_RESULT: result.folder, STUDIO_PACKAGES: copy, NEXT_TELEMETRY_DISABLED: '1' },
      }
    },
    /** A new folder that a site and its tests may both write to. Two sites at a time must not share one. */
    async shared(): Promise<string> {
      const folder = join(workspace.folder, `shared-${randomUUID()}`)
      await mkdir(folder, { mode: 0o700 })
      return folder
    },
    async close(): Promise<void> {
      await Promise.all([rm(place, { recursive: true, force: true, maxRetries: 3 }), workspace.remove()])
    },
  }
}

/** Runs one job in its room and reads what it signed. */
export async function runIn(room: Room, command: string[], { env, ...options }: NonNullable<Parameters<typeof runConfined>[2]>) {
  const ended = await runConfined(room.policy, command, { env: { ...room.env, ...env }, ...options })
  return { ...ended, result: ended.code === null ? undefined : await room.result.read() }
}

/** A program of one of the copy's packages. */
export const programIn = (copy: string, path: string) => join(copy, 'node_modules', path)
