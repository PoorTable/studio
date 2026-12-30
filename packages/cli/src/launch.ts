import { agentHomeFor, AGENTS, findCommand, forgetKey, isPlanSignIn, launchFor, MODELS, runJob, SetupError, type JobResult, type Launch, type ModelId } from '@studio/agents'
import type { ModelChoice } from '@studio/project'
import type { Keys } from './keys.ts'

export function isSignedIn(id: ModelId): boolean {
  const { signIn } = MODELS[id]
  return signIn !== null && isPlanSignIn(agentHomeFor(id), signIn.file)
}

/** What starts a model's agent, with the model's own key and no other. What is missing is said in words for the page. */
export function launchOf(id: ModelId, { localModel, passEnv }: Pick<ModelChoice, 'localModel' | 'passEnv'>, keys?: Keys): Launch {
  const { label, company, signIn, suggestedEnv, agent, command } = MODELS[id]
  if (keys && !findCommand(agent, command[0]!)) throw new SetupError(`${label} needs ${AGENTS[agent].name}, which isn't installed yet. Install it under Models.`)
  const own = keys?.of(id)
  const env = own?.key && suggestedEnv ? { ...process.env, [suggestedEnv]: own.key } : process.env
  const wanted = own?.key && suggestedEnv ? [...new Set([suggestedEnv, ...passEnv])] : passEnv
  const unset = wanted.filter((variable) => /^[A-Z][A-Z0-9_]*$/.test(variable) && !env[variable])
  // This says first which program is missing, because without it a key is of no use.
  const launch = launchFor(id, { passEnv: wanted.filter((variable) => !unset.includes(variable)), localModel: localModel ?? undefined, env })
  if (launch.secrets.length > 0 || company === null || isSignedIn(id)) return launch
  if (own?.state === 'locked') throw new SetupError(`This computer doesn't open the key for ${label} right now. Save it again under Models.`)
  if (keys) throw new SetupError(`${label} needs a key${signIn ? ' or a sign-in' : ''}. Add it under Models.`)
  if (unset[0]) throw new SetupError(`${unset[0]} isn't set in the terminal that runs Studio. Stop Studio, set it there and start Studio again. This app goes on from here.`)
  return launch
}

/** Removes a key that a job left as its sign-in, when Studio was killed before it could. */
export function forgetLeftKeys(): void {
  for (const { id, signIn } of Object.values(MODELS)) if (signIn) forgetKey(agentHomeFor(id), signIn.file)
}

/** Runs one job, and leaves no key behind in the agent's own folder. */
export async function runWithKey(id: ModelId, job: Parameters<typeof runJob>[0], launch: Launch): Promise<JobResult> {
  try {
    return await runJob(job, launch)
  } finally {
    const { signIn } = MODELS[id]
    if (signIn) forgetKey(launch.agentHome, signIn.file)
  }
}
