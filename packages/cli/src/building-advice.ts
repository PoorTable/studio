import { MODEL_SERVERS, type Context, type ModelServer } from '@studio/agents'

/** Coding tools need this much, by Ollama's own advice. */
const BUILDING_CONTEXT = 64_000

/** Whether a model takes in enough to build with, and what the user can do if it doesn't. */
export function buildingAdvice(kind: ModelServer['kind'], { loaded, most }: Context): { canBuild: boolean; warning: string | null } {
  const count = (tokens: number) => tokens.toLocaleString('en-US')
  const { raiseContext } = MODEL_SERVERS[kind]
  if (most !== null && most < BUILDING_CONTEXT) {
    const tooSmall = `This model takes in at most ${count(most)} tokens. Building needs at least ${count(BUILDING_CONTEXT)}, so choose another model for building.`
    const more = loaded !== null && loaded < most
      ? ` It has ${count(loaded)} now. To give it all of them for other steps, which takes more memory, ${raiseContext(most)}`
      : ''
    return { canBuild: false, warning: tooSmall + more }
  }
  if (loaded === null) {
    return { canBuild: true, warning: `Studio couldn't find out this model's context size. Building needs at least ${count(BUILDING_CONTEXT)} tokens.` }
  }
  if (loaded >= BUILDING_CONTEXT) return { canBuild: true, warning: null }
  const advice = raiseContext(BUILDING_CONTEXT)
  return {
    canBuild: false,
    warning: `Context is ${count(loaded)} tokens. Building needs at least ${count(BUILDING_CONTEXT)}. ${advice[0]!.toUpperCase()}${advice.slice(1)}`,
  }
}
