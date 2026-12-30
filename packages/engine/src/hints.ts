import type { Hint } from '@studio/project'
import type { App } from './app.ts'
import type { JobStep } from './next.ts'
import type { Part } from './packets.ts'
import type { Repository } from './repository.ts'

const MOST_HINTS = 3

/** Lessons and guides for one job. They take up at most a fifth of the packet, and never change the job. */
export async function hintsFor(app: App, step: JobStep, commit: string, text: string, packetLimit: number): Promise<Hint[]> {
  const maxCharacters = Math.floor(packetLimit / 5)
  const found = app.options.knowledge.find({
    app: app.record.id, job: step.job, text, libraries: await librariesAt(app.repository, commit), cloud: app.options.isCloud(step.model), maxCharacters,
  }).slice(0, MOST_HINTS)
  return found.filter((_, index) => found.slice(0, index + 1).reduce((sum, hint) => sum + hint.text.length + hint.title.length, 0) <= maxCharacters)
}

export function hintPart(hints: Hint[]): Part {
  const all = hints.map(({ title, text }) => `${title}\n${text}`).join('\n\n')
  return { title: 'Hints from earlier work', from: 'earlier work', text: all && `These may not fit. They never change what you have to do or what you may change.\n\n${all}` }
}

/** Counts how a job went that had these hints. */
export function countHints(app: App, hints: { id: string }[], passed: boolean): void {
  if (hints.length > 0) app.options.knowledge.used(hints.map(({ id }) => id), passed)
}

/** Major versions by name, from the project's `package.json`. */
export async function librariesAt(repository: Repository, commit: string): Promise<Record<string, number>> {
  const text = await repository.read(commit, 'package.json')
  try {
    const { dependencies = {}, devDependencies = {} } = JSON.parse(text?.toString('utf8') ?? '{}')
    return Object.fromEntries(Object.entries({ ...devDependencies, ...dependencies }).flatMap(([name, version]) => {
      const major = /\d+/.exec(String(version))
      return major ? [[name, Number(major[0])]] : []
    }))
  } catch {
    return {}
  }
}
