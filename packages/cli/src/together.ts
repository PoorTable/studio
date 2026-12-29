import { launchFor, MODEL_SERVERS, MODELS, runJob, serverFor, SetupError, type JobResult, type ModelId } from '@studio/agents'
import { websiteBlueprint } from '@studio/blueprint-website'
import { openStudio, type AgentJob, type Engine } from '@studio/engine'
import { writeReports } from '@studio/evidence'
import { openKnowledge } from '@studio/knowledge'
import type { Checks, ModelChoice } from '@studio/project'
import { explain } from './fit.ts'
import { modelList } from './models.ts'

const notYet = async () => { throw new Error("Studio can't check websites yet.") }
const checks: Checks = { run: notYet, confirmFailing: notYet, testFile: (requirement) => `tests/acceptance/${requirement}.spec.ts`, names: [] }

/** The engine with every real part. It goes on with the apps at once. */
export async function openRealStudio(home: string, projects: string): Promise<Engine> {
  const blueprint = { ...websiteBlueprint({ home }), checks }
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
async function agent({ model, localModel, passEnv }: ModelChoice, job: AgentJob): Promise<JobResult> {
  if (!isKnown(model)) throw new SetupError(`Studio doesn't know the model "${model}". Choose another one under Models.`)
  if (model === 'local' && !localModel) throw new SetupError('Say under Models which local model to use, such as qwen3:8b.')
  const result = await runJob(job, launchFor(model, { passEnv, localModel: localModel ?? undefined }))
  return result.outcome === 'needs-sign-in' ? { ...result, detail: explain(model, result) } : result
}
