import type { Brief, CheckRequest, Plan, Task } from '@studio/project'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { write } from './project.ts'

export function git(folder: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Studio', '-c', 'user.email=studio@localhost', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: folder, encoding: 'utf8' }).trim()
}

/** Saves everything in a folder as one commit. */
export function commit(folder: string): string {
  git(folder, 'add', '--all', '--force', '--', '.', ':!node_modules', ':!.studio')
  git(folder, 'commit', '--quiet', '--allow-empty', '--message', 'Work')
  return git(folder, 'rev-parse', 'HEAD')
}

export const task: Task = {
  id: 'T2', title: 'Habits', module: 'habits', criteria: ['R1.1', 'R1.2'], details: 'Build the list.', files: ['src/app/page.tsx'],
  names: [], dependsOn: [], packages: [], components: [],
}

export const brief: Brief = {
  name: 'Two & Two', idea: 'Habits', summary: 'Habits', audience: 'Us', pages: [{ path: '/', name: 'Today', purpose: 'All of it' }], data: [], assumptions: [], outOfScope: [],
  requirements: [
    { id: 'R1', title: 'List', text: 'A list of habits', criteria: [
      { id: 'R1.1', text: 'A new habit is on the list', test: 'browser' }, { id: 'R1.2', text: 'A name is needed', test: 'browser' }, { id: 'R1.3', text: 'It feels calm', test: 'by-hand' },
    ] },
    { id: 'R2', title: 'Forms', text: 'Forms help', criteria: [{ id: 'R2.1', text: 'A form says what is wrong', test: 'browser' }] },
  ],
}

export const plan: Plan = { tasks: [{ ...task, id: 'T1', title: 'First', criteria: ['R2.1'], module: 'forms' }, task] }

/** A request for a folder that is a repository already. */
export function requestFor(t: TestContext, copy: string, base: string, changes: Partial<Task> = {}): CheckRequest {
  const evidence = join(tempFolder(t), 'evidence')
  mkdirSync(evidence)
  return { copy, base, task: { ...task, ...changes }, plan, brief, evidence, finished: [], tested: [] }
}

/** A repository with one commit of `before`, and a second one with these changes on top. `change` returns true when it has saved them itself. */
export function repositoryWith(t: TestContext, before: Record<string, string>, change: (folder: string) => void | true): { copy: string; base: string } {
  const copy = tempFolder(t)
  git(copy, 'init', '--quiet')
  write(copy, before)
  const base = commit(copy)
  if (!change(copy)) commit(copy)
  return { copy, base }
}
