import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Brief, CheckResult, Plan, TaskEvidence } from '../../project/src/index.ts'
import { CHECKS, writeYaml } from '../../project/src/index.ts'
import { tempFolder } from '../../boundary/test/helpers.ts'

export const brief = (): Brief => ({
  name: 'Twosome',
  idea: 'a habit tracker for two',
  summary: 'Habits that two people tick together.',
  audience: 'Ana and Ben',
  pages: [{ path: '/', name: 'Week', purpose: 'Both weeks' }],
  data: [],
  requirements: [
    { id: 'R1', title: 'Habits', text: 'Add and remove habits', criteria: [{ id: 'R1.1', text: 'A new habit stays after reopening', test: 'browser' }] },
    { id: 'R2', title: 'Own ticks', text: 'Each of us ticks our own', criteria: [{ id: 'R2.1', text: 'Ticking for Ana leaves Ben empty', test: 'browser' }] },
  ],
  assumptions: [],
  outOfScope: [],
})

export const plan = (): Plan => ({
  tasks: [
    { id: 'T1', title: 'Habit list', module: 'habits', criteria: ['R1.1'], details: 'List.', files: [], names: [], dependsOn: [], packages: [], components: [] },
    { id: 'T2', title: 'Ticks', module: 'ticks', criteria: ['R2.1'], details: 'Ticks.', files: [], names: [], dependsOn: ['T1'], packages: [], components: [] },
  ],
})

export const passedChecks = (): CheckResult[] => CHECKS.map((check) => ({ check, outcome: 'passed', failures: [], ms: 1200 }))

export function result(task: string, criterion: string): TaskEvidence {
  return {
    task,
    title: task === 'T1' ? 'Habit list' : 'Ticks',
    module: task === 'T1' ? 'habits' : 'ticks',
    criteria: [{
      id: criterion,
      outcome: 'passed',
      tests: [`${criterion}: works in the browser`],
      screenshots: [{ file: 'shots/phone.png', width: 390, label: 'Week' }, { file: 'shots/desktop.png', width: 1280, label: 'Week' }],
      recording: 'run.webm',
    }],
    checks: passedChecks(),
    builtBy: { model: 'deepseek', agentModel: 'deepseek-chat', attempts: 2 },
    costUsd: 0.04,
    hints: ['Server Actions in Next.js 16'],
    finishedAt: task === 'T1' ? '2026-12-29T10:00:00.000Z' : '2026-12-29T11:00:00.000Z',
  }
}

/** The words that each result was tested with, as the engine records them. */
function wordsFor(brief: Brief, value: TaskEvidence): Record<string, string> {
  const ids = new Set(value.criteria.map((each) => each.id))
  return Object.fromEntries(brief.requirements
    .filter((requirement) => requirement.criteria.some(({ id }) => ids.has(id)))
    .flatMap((requirement) => [[requirement.id, requirement.text], ...requirement.criteria.map(({ id, text }) => [id, text])]))
}

/** A one-pixel PNG. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

export function put(project: string, path: string, content: string | Buffer): void {
  mkdirSync(dirname(join(project, path)), { recursive: true })
  writeFileSync(join(project, path), content)
}

export const read = (project: string, path: string): string => readFileSync(join(project, path), 'utf8')

export function git(project: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd: project,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  }).trim()
}

export function commit(project: string, message = 'work'): string {
  git(project, 'add', '-A')
  git(project, 'commit', '-qm', message)
  return git(project, 'rev-parse', 'HEAD')
}

/** Takes what changed into the last commit, so that it counts as saved with the results. */
export function amend(project: string): void {
  git(project, 'add', '-A')
  git(project, 'commit', '-q', '--amend', '--no-edit', '--allow-empty')
}

export function addResult(project: string, value: TaskEvidence): void {
  const folder = `studio/evidence/${value.task}`
  put(project, `${folder}/result.json`, JSON.stringify(value, null, 2))
  put(project, `${folder}/shots/phone.png`, PIXEL)
  put(project, `${folder}/shots/desktop.png`, PIXEL)
  put(project, `${folder}/run.webm`, 'not really a video')
}

/** A project with two finished tasks, everything committed. */
export async function example(t: { after(work: () => void): void }, change: (parts: { brief: Brief; plan: Plan; results: TaskEvidence[] }) => void = () => {}) {
  const project = tempFolder(t)
  const parts = { brief: brief(), plan: plan(), results: [result('T1', 'R1.1'), result('T2', 'R2.1')] }
  change(parts)
  for (const each of parts.results) each.words ??= wordsFor(parts.brief, each)
  put(project, 'src/app/page.tsx', 'export default () => null\n')
  mkdirSync(join(project, 'studio'))
  await writeYaml(join(project, 'studio/brief.yaml'), parts.brief)
  await writeYaml(join(project, 'studio/plan.yaml'), parts.plan)
  for (const each of parts.results) addResult(project, each)
  git(project, 'init', '-q')
  const hash = commit(project)
  return { project, hash }
}
