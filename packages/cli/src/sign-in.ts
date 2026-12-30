import { agentHomeFor, createAgentHome, findCommand, MODELS, programFor, SetupError, studioHome, type ModelId } from '@studio/agents'
import { chmod, lstat, mkdir, mkdtempDisposable, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { withoutKeys } from './keys.ts'

/**
 * Runs the vendor's own sign-in through `run`, which returns its exit code. It isn't confined, because it has to
 * open the browser. So it gets an empty home, not the agent's, where a job could have left settings that send the
 * sign-in elsewhere. Returns that code, and keeps the sign-in when it's 0.
 */
export async function signIn(id: ModelId, run: (command: string[], env: NodeJS.ProcessEnv) => Promise<number>): Promise<number> {
  const { label, signIn: way, agent } = MODELS[id]
  if (!way) throw new SetupError(`${label} has no sign-in that Studio can use.`)
  programFor(id) // Without the agent, a sign-in is no use.
  const agentHome = agentHomeFor(id)
  await createAgentHome(agentHome)
  // These would lead it to the user's own settings and sign-in.
  const leadsAway = (name: string) => way.ownVariables.test(name) || /^XDG_(CONFIG|DATA|STATE|CACHE)_/.test(name)
  const env = Object.fromEntries(Object.entries(withoutKeys(process.env)).filter(([name]) => !leadsAway(name)))
  await using home = await mkdtempDisposable(join(studioHome(), 'signin-'))
  const code = await run([findCommand(agent, way.command[0]!) ?? way.command[0]!, ...way.command.slice(1)], { ...env, HOME: home.path })
  if (code !== 0) return code
  const saved = join(home.path, way.file)
  if (!(await lstat(saved).catch(() => null))?.isFile()) {
    throw new SetupError(`${label}'s sign-in finished, but it saved nothing that Studio can use. Use a key instead.`)
  }
  // Start the settings folder afresh. A job could have left a link there.
  const folder = dirname(join(agentHome, way.file))
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { mode: 0o700 })
  await chmod(saved, 0o600)
  await rename(saved, join(agentHome, way.file))
  return 0
}
