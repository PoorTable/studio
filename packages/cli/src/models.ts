import { AGENTS, findCommand, MODEL_SERVERS, MODELS, programFor, SetupError, studioHome, type ModelId } from '@studio/agents'
import type { ModelInfo, Stage } from '@studio/project'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { JOB_NAMES, STEPS, type FitReport } from './fit.ts'
import type { Keys } from './keys.ts'
import { isSignedIn } from './launch.ts'

const SERVER_PORTS = Object.values(MODEL_SERVERS).map(({ port }) => port)

const STAGE_OF: Record<(typeof STEPS)[number], Stage> = { questions: 'questions', look: 'design', planning: 'planning', tests: 'tests', building: 'building' }

/** What Studio knows about each model without giving it a job: what is missing, and what its last fit test found. */
export function modelList(serverPorts = SERVER_PORTS, keys?: Keys): Promise<ModelInfo[]> {
  return Promise.all(Object.values(MODELS).map(async ({ id, label, company, suggestedEnv }) => {
    const report = await lastFit(id)
    return {
      id, label, company,
      problem: await problemOf(id, serverPorts, keys),
      // Whoever signed in with a plan shouldn't pay for a key besides. A key that was saved needs no variable.
      suggestedEnv: isSignedIn(id) || (keys && (keys.of(id) || !process.env[suggestedEnv ?? ''])) ? null : suggestedEnv,
      suits: report?.suits.map((step) => STAGE_OF[step]) ?? null,
      notes: report ? notesOf(id, report, keys !== undefined) : [],
      localModel: report?.localModel ?? null,
    }
  }))
}

async function problemOf(id: ModelId, serverPorts: number[], keys?: Keys): Promise<string | null> {
  const { label, company, signIn, suggestedEnv, agent, command } = MODELS[id]
  if (keys && !findCommand(agent, command[0]!)) return `${label} needs ${AGENTS[agent].name}, which isn't installed yet.`
  try {
    programFor(id)
  } catch (error) {
    if (error instanceof SetupError) return error.message
    throw error
  }
  if (company === null) {
    return (await Promise.all(serverPorts.map(answers))).includes(true) ? null : 'Neither Ollama nor LM Studio is running on this computer. Start one of them.'
  }
  if (isSignedIn(id) || (suggestedEnv && process.env[suggestedEnv])) return null
  if (keys) {
    const own = keys.of(id)
    if (own?.key) return null
    if (own) return `This computer doesn't open the key for ${label} right now. Save it again.`
    return `${label} needs a key${signIn ? ' or a sign-in' : ''}.`
  }
  return signIn
    ? `${label} isn't signed in. Run studio signin ${id} in a terminal, or put a key in the variable ${suggestedEnv} and start Studio again.`
    : `${label} needs a key, and ${suggestedEnv} isn't set in Studio's terminal. Set it there and start Studio again, or name another variable under Models.`
}

async function answers(port: number): Promise<boolean> {
  try {
    await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })).body?.cancel()
    return true
  } catch {
    return false
  }
}

function notesOf(id: ModelId, { suits, warnings, localModel, jobs }: FitReport, inApp: boolean): string[] {
  return [
    ...(localModel ? [`Tested with ${localModel}.`] : []),
    ...(suits.length === 0 ? [inApp ? `It failed its last test: ${jobs.filter(({ passed }) => !passed).map(({ name }) => JOB_NAMES[name] ?? name).join(', ')}.` : `It failed its last test. To see why, run: studio doctor ${id}`] : []),
    ...warnings,
  ]
}

const fileOf = (id: ModelId) => join(studioHome(), 'doctor', `${id}.json`)

export async function saveFit(report: FitReport): Promise<void> {
  await mkdir(join(studioHome(), 'doctor'), { recursive: true, mode: 0o700 })
  await writeFile(fileOf(report.model), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
}

/** Null when there was no test, when nothing can be made of its result, or when it's from before models had to write a look. */
async function lastFit(id: ModelId): Promise<FitReport | null> {
  try {
    const report: FitReport = JSON.parse(await readFile(fileOf(id), 'utf8'))
    const isWhole = report.suits.every((step) => STEPS.includes(step)) && Array.isArray(report.warnings) && report.jobs.some(({ name }) => name === 'look')
    return isWhole ? report : null
  } catch {
    return null
  }
}
