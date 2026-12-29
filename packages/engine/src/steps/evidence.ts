// Turns the results of the checks into proof that is saved with the project.
import type { CheckRequest, CheckResult, CriterionResult, Requirement, TaskEvidence } from '@studio/project'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import type { App } from '../app.ts'
import { readPlain } from '../leftovers.ts'
import { missingProof, provenCriteria, unproven, type Results } from '../proof.ts'
import type { Files } from '../repository.ts'
import { requirementsWith } from '../rules.ts'

const LARGEST_PICTURE = 20 * 1024 * 1024
const PICTURES = ['.png', '.jpg', '.jpeg', '.webp']
const LARGEST_RECORDING = 100 * 1024 * 1024
const RECORDINGS = ['.webm', '.mp4']

export interface Proven { evidence: TaskEvidence; files: Files; recordings: string[] }

/** What the results prove, or why they don't. `about.words` are the texts that the tests were written for. */
export async function prove(app: App, { task, brief, evidence: folder }: CheckRequest, results: Results, about: Omit<TaskEvidence, 'criteria' | 'checks' | 'finishedAt'>): Promise<{ checks: CheckResult[]; problems: string[]; proven: Proven | null }> {
  const { checks } = results
  const missing = missingProof(task, brief, results)
  if (missing.length > 0) return { checks, problems: missing, proven: null }
  const { criteria, files, recordings } = await collect(about.task, folder, provenCriteria(task, brief, results.criteria))
  const evidence = { ...about, criteria, checks, finishedAt: afterAllOthers(app) }
  // The same rule as for the whole app, or one could be built completely and never be done.
  const problems = unproven(asTested(requirementsWith(brief, task.criteria), about.words ?? {}), [{ evidence }])
  if (problems.length > 0) return { checks, problems, proven: null }
  files.set(`studio/evidence/${about.task}/result.json`, Buffer.from(`${JSON.stringify(evidence, null, 2)}\n`))
  return { checks, problems, proven: { evidence, files, recordings } }
}

/** Recordings are too large for Git. They stay next to the rest of the evidence on this computer. */
export async function keepRecordings(app: App, id: string, folder: string, { recordings }: Proven): Promise<void> {
  for (const file of recordings) {
    const target = join(app.folder, 'studio/evidence', id, file)
    await mkdir(dirname(target), { recursive: true })
    await copyFile(join(folder, file), target)
  }
}

/** During a change, finished parts were tested under words that the brief no longer has. Whether the app is proven is asked elsewhere. */
function asTested(requirements: Requirement[], words: Record<string, string>): Requirement[] {
  const old = <T extends { id: string; text: string }>(each: T): T => ({ ...each, text: words[each.id] ?? each.text })
  return requirements.map((each) => ({ ...old(each), criteria: each.criteria.map(old) }))
}

/** The newest result counts, so a clock that was set back must not make an old one the newest. */
function afterAllOthers({ record, now }: App): string {
  const others = record.tasks.flatMap(({ evidence }) => (evidence ? [Date.parse(evidence.finishedAt) + 1] : []))
  return new Date(Math.max(now().getTime(), ...others)).toISOString()
}

/** Generated code ran while these files were written, so they are read as carefully as an agent's. */
async function collect(id: string, folder: string, criteria: CriterionResult[]): Promise<{ criteria: CriterionResult[]; files: Files; recordings: string[] }> {
  const files: Files = new Map()
  const recordings: string[] = []
  const kept: CriterionResult[] = []
  for (const criterion of criteria) {
    const screenshots = []
    for (const screenshot of criterion.screenshots) {
      const { bytes } = isKind(screenshot.file, PICTURES) ? await readPlain(folder, screenshot.file, LARGEST_PICTURE) : {}
      if (!bytes || !isPicture(bytes)) continue
      files.set(`studio/evidence/${id}/${screenshot.file}`, bytes)
      screenshots.push(screenshot)
    }
    const file = criterion.recording
    const recording = file && isKind(file, RECORDINGS) && !(await readPlain(folder, file, LARGEST_RECORDING)).problem ? file : null
    if (recording) recordings.push(recording)
    kept.push({ ...criterion, screenshots, recording })
  }
  return { criteria: kept, files, recordings }
}

/** An ordinary relative path to a file of this kind. */
function isKind(file: string, kinds: string[]): boolean {
  return /^[\w-][\w. -]*(\/[\w-][\w. -]*)*$/.test(file) && kinds.includes(extname(file).toLowerCase())
}

/** The first bytes of PNG, JPEG and WebP files. The reports count nothing else as a screenshot. */
function isPicture(content: Buffer): boolean {
  const start = content.subarray(0, 12).toString('latin1')
  return start.startsWith('\x89PNG\r\n\x1a\n') || start.startsWith('\xff\xd8\xff') || (start.startsWith('RIFF') && start.endsWith('WEBP'))
}
