import { launchFor, MODEL_SERVERS, MODELS, runJob, serverFor, SetupError, type JobResult, type ModelId } from '@studio/agents'
import { websiteBlueprint } from '@studio/blueprint-website'
import { openStudio, type AgentJob, type Engine } from '@studio/engine'
import { writeReports } from '@studio/evidence'
import { openKnowledge } from '@studio/knowledge'
import type { ModelChoice } from '@studio/project'
import { explain } from './fit.ts'
import { modelList } from './models.ts'

/** The engine with every real part. It goes on with the apps at once. */
export async function openRealStudio(home: string, projects: string): Promise<Engine> {
  const blueprint = websiteBlueprint({ home })
  let studio: Engine | undefined
  const knowledge = openKnowledge({ folder: home, guides: blueprint.guides, switches: (id) => studio?.switches(id) })
  studio = await openStudio({
    home, projects, blueprint, knowledge, agent,
    models: () => modelList(),
    // One that Studio doesn't know could be anywhere.
    isCloud: ({ model }) => !isKnown(model) || MODELS[model].company !== null,
    async contextOf({ model, localModel }) {
      if (model !== 'local' || !localModel) return null
      const server = serverFor(localModel)
      return (await MODEL_SERVERS[server.kind].contextOf(server)).loaded
    },
    report: writeReports,
  })
  return studio
}

const isKnown = (model: string): model is ModelId => Object.hasOwn(MODELS, model)

/** What goes wrong here is shown on the page, so it says what to do there. */
export async function agent({ model, localModel, passEnv }: ModelChoice, job: AgentJob): Promise<JobResult> {
  if (!isKnown(model)) throw new SetupError(`Studio doesn't know the model "${model}". Choose another one under Models.`)
  if (model === 'local' && !localModel) throw new SetupError('Say under Models which local model to use, such as qwen3:8b.')
  const unset = passEnv.find((variable) => /^[A-Z][A-Z0-9_]*$/.test(variable) && !process.env[variable])
  // This says first which program is missing, because without it a key is of no use.
  const launch = launchFor(model, { passEnv: passEnv.filter((variable) => variable !== unset), localModel: localModel ?? undefined })
  if (unset) throw new SetupError(`${unset} isn't set in the terminal that runs Studio. Stop Studio, set it there and start Studio again. This app goes on from here.`)
  const result = await runJob(job, launch)
  return result.outcome === 'needs-sign-in' ? { ...result, detail: explain(model, result) } : result
}
