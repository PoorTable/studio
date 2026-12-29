import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { addRules } from './mac-rules.ts'

const TOOL = join(import.meta.dirname, 'job-processes.js')

/** Marks everything that a command starts as part of this job. See `job-processes.js`. */
export function markJob(command: string, job: string): string {
  return addRules(command, [`(allow mach-lookup (global-name "studio.job.${job}"))`])
}

/** Those of these processes that belong to the job. */
export async function processesOf(job: string, pids: number[]): Promise<number[]> {
  if (pids.length === 0) return []
  return (await ask('find', job, ...pids.map(String))).split(' ').filter(Boolean).map(Number)
}

/** Ends everything that belongs to the job and nothing else. Whatever ignores the polite way is ended after the grace. */
export async function endJob(job: string, graceMs: number): Promise<void> {
  if (await ask('end', job, String(graceMs)) !== 'ended') throw new Error('Something that this job started keeps running, and Studio could not end it.')
}

async function ask(...question: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)('/usr/bin/osascript', ['-l', 'JavaScript', TOOL, ...question], { timeout: 20_000, killSignal: 'SIGKILL' })
    .catch((cause) => { throw new Error("Studio couldn't ask macOS which programs belong to this job.", { cause }) })
  return stdout.trim()
}
