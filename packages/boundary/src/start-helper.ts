import { fork } from 'node:child_process'
import { join } from 'node:path'
import type { Order, Report } from './helper.ts'
import type { Refusal } from './refusals.ts'

const HELPER = join(import.meta.dirname, 'helper.ts')
const OUTPUT_LIMIT = 200_000

interface HelperJob {
  /** How the command ended, or null when it was stopped. Settles once nothing of it is left. */
  ended: Promise<number | null>
  stop(): void
  /** The end of what the command printed. Untrusted. */
  output(): string
  refusals(): Refusal[]
}

/** Has a helper process of its own carry out one order. */
export function startHelper(order: Order, onOutput?: (text: string) => void): HelperJob {
  const helper = fork(HELPER, {
    // Out of reach of Ctrl+C, which would end it before it has cleaned up. It ends when this process does.
    detached: true,
    // The sandbox package looks for files to protect in the folder that it runs in. This one has none.
    cwd: import.meta.dirname,
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })
  let output = ''
  let errors = ''
  const refused: Refusal[] = []
  let result: { ended: number | null } | { failed: string } | undefined
  helper.on('message', (report: Report) => {
    if ('output' in report) {
      output = (output + report.output).slice(-OUTPUT_LIMIT)
      onOutput?.(report.output)
    } else if ('refused' in report) {
      refused.push(report.refused)
    } else {
      result = report
    }
  })
  helper.stderr!.setEncoding('utf8').on('data', (text: string) => { errors = (errors + text).slice(-2000) })
  const ended = new Promise<number | null>((resolve, reject) => {
    helper.on('error', reject)
    // After the last message, unlike 'exit'.
    helper.on('close', () => {
      if (result && 'ended' in result) resolve(result.ended)
      else reject(new Error(result?.failed ?? `Studio's helper stopped unexpectedly. ${errors}`))
    })
  })
  ended.catch(() => {})
  const send = (message: Order | 'stop') => {
    if (helper.connected) helper.send(message, () => {}) // If it has gone, 'close' says so.
  }
  send(order)
  return { ended, stop: () => send('stop'), output: () => output, refusals: () => [...refused] }
}
