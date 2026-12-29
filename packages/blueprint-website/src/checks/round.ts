import { CHECKS, type CheckName, type CheckResult } from '@studio/project'
import { shortList } from './failures.ts'

/**
 * Goes through the checks in their order and stops after the first that fails. Work that several checks
 * need may already be running, so a check takes as long as the round had to wait for it.
 */
export async function goThrough(steps: Record<CheckName, () => Promise<string[]>>, onResult?: (result: CheckResult) => void): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  let hasFailed = false
  for (const check of CHECKS) {
    const startedAt = performance.now()
    const failures: string[] = hasFailed ? [] : shortList(await steps[check]())
    const result: CheckResult = { check, outcome: hasFailed ? 'not-run' : failures.length > 0 ? 'failed' : 'passed', failures, ms: Math.round(performance.now() - startedAt) }
    hasFailed ||= failures.length > 0
    results.push(result)
    onResult?.(result)
  }
  return results
}
