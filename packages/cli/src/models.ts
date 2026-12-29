import { agentHomeFor, MODEL_SERVERS, MODELS, programFor, SetupError, studioHome, type ModelId } from '@studio/agents'
import type { ModelInfo, Stage } from '@studio/project'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { STEPS, type FitReport } from './fit.ts'

const SERVER_PORTS = Object.values(MODEL_SERVERS).map(({ port }) => port)

const STAGE_OF: Record<(typeof STEPS)[number], Stage> = { questions: 'questions', look: 'design', planning: 'planning', tests: 'tests', building: 'building' }

/** What Studio knows about each model without giving it a job: what is missing, and what its last fit test found. */
export function modelList(serverPorts = SERVER_PORTS): Promise<ModelInfo[]> {
  return Promise.all(Object.values(MODELS).map(async ({ id, label, company, suggestedEnv }) => {
    const report = await lastFit(id)
    return {
      id, label, company,
      problem: await problemOf(id, serverPorts),
      // Whoever signed in with a plan shouldn't pay for a key besides.
      suggestedEnv: isSignedIn(id) ? null : suggestedEnv,
      suits: report?.suits.map((step) => STAGE_OF[step]) ?? null,
      notes: report ? notesOf(id, report) : [],
      localModel: report?.localModel ?? null,
    }
  }))
}

function isSignedIn(id: ModelId): boolean {
  const { signIn } = MODELS[id]
  return signIn !== null && existsSync(join(agentHomeFor(id), signIn.file))
}

async function problemOf(id: ModelId, serverPorts: number[]): Promise<string | null> {
  try {
    programFor(id)
  } catch (error) {
    if (error instanceof SetupError) return error.message
    throw error
  }
  const { label, company, signIn, suggestedEnv } = MODELS[id]
  if (company === null) {
    return (await Promise.all(serverPorts.map(answers))).includes(true) ? null : 'Neither Ollama nor LM Studio is running on this computer. Start one of them.'
  }
  if (isSignedIn(id) || (suggestedEnv && process.env[suggestedEnv])) return null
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

function notesOf(id: ModelId, { suits, warnings, localModel }: FitReport): string[] {
  return [
    ...(localModel ? [`Tested with ${localModel}.`] : []),
    ...(suits.length === 0 ? [`It failed its last test. To see why, run: studio doctor ${id}`] : []),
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
