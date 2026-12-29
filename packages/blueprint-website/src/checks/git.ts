import { gitCommand } from '@studio/project'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { buffer, text } from 'node:stream/consumers'

export interface Entry {
  /** `100644` for a file, `120000` for a link, `160000` for another repository. */
  mode: string
  hash: string
  size: number
}

/** Every file of a commit by path. */
export type Tree = ReadonlyMap<string, Entry>

/** Runs Git on a copy that no agent could reach, with settings of our own only. */
export async function git(copy: string, args: string[], { input, index, allowed = [0] }: { input?: string; index?: string; allowed?: number[] } = {}): Promise<Buffer> {
  const { args: before, env } = gitCommand({ outside: copy, gitDir: join(copy, '.git'), workTree: copy })
  const child = spawn('git', [...before, ...args], { cwd: copy, env: { ...env, ...(index && { GIT_INDEX_FILE: index }) } })
  child.stdin.on('error', () => {}) // It ended early, and its code says so.
  child.stdin.end(input)
  const ended = new Promise<number | null>((resolve, reject) => child.once('error', reject).once('close', resolve))
  const [output, errors, code] = await Promise.all([buffer(child.stdout), text(child.stderr), ended])
  if (!allowed.includes(code ?? -1)) throw new Error(`git ${args[0]} failed: ${errors.trim().slice(-1000)}`)
  return output
}

export async function treeOf(copy: string, commit: string): Promise<Tree> {
  const list = (await git(copy, ['ls-tree', '-r', '-z', '-l', '--full-tree', commit])).toString('utf8')
  return new Map(list.split('\0').filter(Boolean).map((line) => {
    const [mode, , hash, size] = line.slice(0, line.indexOf('\t')).split(/ +/)
    return [line.slice(line.indexOf('\t') + 1), { mode: mode!, hash: hash!, size: Number(size) || 0 }]
  }))
}

/** The text of a file, or empty when the commit doesn't have it. */
export async function textAt(copy: string, tree: Tree, path: string): Promise<string> {
  const entry = tree.get(path)
  return entry?.mode.startsWith('100') ? (await git(copy, ['cat-file', 'blob', entry.hash])).toString('utf8') : ''
}

/** The files that aren't the same in two commits. */
export function changesBetween(before: Tree, after: Tree): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path)?.hash !== after.get(path)?.hash || before.get(path)?.mode !== after.get(path)?.mode).toSorted()
}
