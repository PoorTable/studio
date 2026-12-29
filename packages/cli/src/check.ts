import { plainText, SetupError, studioHome } from '@studio/agents'
import { websiteBlueprint } from '@studio/blueprint-website'
import { checkProject, type ProjectChecks } from '@studio/engine'
import type { CheckName, CheckResult } from '@studio/project'
import { resolve } from 'node:path'
import { untilInterrupted } from './interrupt.ts'

const NAMES: Record<CheckName, string> = {
  scope: 'Right files only', code: 'Clean code', modules: 'Kept modular', design: 'Matches the look',
  unit: 'Small tests', acceptance: 'Does what the brief says', accessibility: 'Accessible', appearance: 'Nothing else moved',
}

/** Checks the app in this folder without any agent. Null when the user stopped it, otherwise whether it passed. */
export async function check(folder = process.cwd()): Promise<boolean | null> {
  const home = resolve(studioHome())
  const result = await untilInterrupted((signal) => checkProject({ folder, home, blueprint: websiteBlueprint({ home }), onResult: printCheck, signal }).catch((error: Error) => {
    if (signal.aborted) return null
    // The checks report what is wrong with the app. They throw only for problems of this computer or this folder.
    throw error.constructor === Error || error.name === 'GitError' ? new SetupError(error.message) : error
  }), 'Stopping the checks…')
  if (!result) return null
  const passed = result.checks.every(({ outcome }) => outcome === 'passed')
  printEnd(result, passed)
  return passed
}

function printCheck({ check: name, outcome, failures, ms }: CheckResult): void {
  if (outcome === 'not-run') return console.log(`– ${NAMES[name]}: not run, because of the problem above`)
  console.log(`${outcome === 'passed' ? '✓' : '✗'} ${NAMES[name]} (${(ms / 1000).toFixed(1)} s)`)
  // Agents influence this text. Indenting every line keeps it apart from what Studio says.
  for (const line of failures) console.log(plainText(line).split('\n').map((each) => `    ${each}`).join('\n'))
}

export function printEnd({ unbuilt, neverFailed, byHand }: ProjectChecks, passed: boolean): void {
  console.log(passed ? '\nEvery check passed.' : '\nThis app has a problem. Fix it, then run studio check again.')
  if (unbuilt.length > 0) console.log(`Not built yet, so not checked: ${plainText(unbuilt.join(', '))}`)
  if (neverFailed.length > 0) console.log(`These tests pass, but nobody has seen them fail, because you said that it works already: ${plainText(neverFailed.join(', '))}`)
  if (byHand.length > 0) console.log(`Only a person can judge: ${plainText(byHand.join(', '))}`)
}
