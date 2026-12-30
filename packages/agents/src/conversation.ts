import {
  client, methods, ndJsonStream, PROTOCOL_VERSION, RequestError,
  type ActiveSession, type ClientContext, type SessionConfigOption, type SessionUpdate,
} from '@agentclientprotocol/sdk'
import type { ConfinedProcess } from '@studio/boundary'
import { Readable, Writable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { decidePermission } from './permissions.ts'

export type Outcome =
  | 'finished' | 'stopped-early' | 'needs-sign-in' | 'model-not-offered'
  | 'agent-error' | 'crashed' | 'timed-out' | 'cancelled'

// Neither wait keeps Studio open once the agent is gone.
const CANCEL_GRACE_MS = 5_000
const CRASH_WAIT_MS = 2_000

/** How a job ended. Thrown to end it from inside. */
export class Ending extends Error {
  readonly outcome: Outcome
  constructor(outcome: Outcome, detail: string) {
    super(detail)
    this.outcome = outcome
  }
}

interface Conversation {
  prompt: string
  workingCopy: string
  agentModel: string | undefined
  roots: string[]
  onUpdate(update: SessionUpdate): void
  onRefused(target: string): void
}

/** Holds one conversation with a running agent and says how it ended. */
export async function talk(child: ConfinedProcess, limitReached: Promise<never>, conversation: Conversation): Promise<Ending> {
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { errors = (errors + chunk).slice(-64_000) })
  child.stdin.on('error', () => {}) // The agent is gone, which `crashed` reports.
  const crashed = child.exited.then(({ code, signal }): never => {
    const how = code === null ? `was ended by ${signal}` : `stopped with code ${code}`
    throw new Ending('crashed', `The agent ${how}.\n${errors.trimEnd().split('\n').slice(-20).join('\n')}`)
  })
  crashed.catch(() => {})
  const orStop = <T>(work: Promise<T>) => Promise.race([work, crashed, limitReached])

  const connection = client({ name: 'studio' })
    .onRequest(methods.client.session.requestPermission, ({ params }) => {
      const { response, refused } = decidePermission(params, conversation.roots)
      if (refused !== null) conversation.onRefused(refused)
      return response
    })
    .connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>))

  let session: ActiveSession | undefined
  let answer: Promise<{ stopReason?: string } | null> | undefined
  try {
    const { protocolVersion } = await orStop(connection.agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: 'studio', version: '0.0.0' },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    }))
    if (protocolVersion !== PROTOCOL_VERSION) {
      return new Ending('agent-error', `The agent speaks protocol version ${protocolVersion}. Studio needs version ${PROTOCOL_VERSION}.`)
    }
    session = await orStop(connection.agent.buildSession(conversation.workingCopy).start())
    if (conversation.agentModel) await orStop(chooseModel(connection.agent, session, conversation.agentModel))
    // Not `session.prompt`, which throws where nobody can catch it when the answer is null.
    answer = connection.agent.request(methods.agent.session.prompt, {
      sessionId: session.sessionId, prompt: [{ type: 'text', text: conversation.prompt }],
    })
    answer.catch(() => {})
    const stopped = answer.then((reply) => ({ kind: 'answer' as const, reason: reply?.stopReason }))
    stopped.catch(() => {})
    for (;;) {
      // Updates first, so none is lost when the answer is already there.
      const message = await orStop(Promise.race([session.nextUpdate(), stopped]))
      if (message.kind === 'session_update') conversation.onUpdate(message.update)
      if (message.kind !== 'answer') continue
      if (message.reason === 'end_turn') return new Ending('finished', '')
      if (typeof message.reason !== 'string') return new Ending('agent-error', 'The agent stopped without saying why.')
      return new Ending('stopped-early', `The agent stopped early: ${message.reason}.`)
    }
  } catch (error) {
    if (error instanceof Ending) {
      if (session && answer && (error.outcome === 'timed-out' || error.outcome === 'cancelled')) {
        await cancel(connection.agent, session.sessionId, answer, crashed)
      }
      return error
    }
    if (error instanceof RequestError) return endingFor(error)
    // The connection broke. If the agent crashed, its exit code says more.
    const crash = await Promise.race([crashed.catch((ending: Ending) => ending), wait(CRASH_WAIT_MS, undefined, { ref: false })])
    return crash ?? new Ending('crashed', 'The agent closed its connection without an answer.')
  } finally {
    connection.close()
  }
}

/** Asks the agent to stop by itself, and gives it a moment to. */
async function cancel(agent: ClientContext, sessionId: string, answer: Promise<unknown>, crashed: Promise<never>): Promise<void> {
  const stopped = async () => {
    await agent.notify(methods.agent.session.cancel, { sessionId })
    await answer
  }
  await Promise.race([stopped(), crashed, wait(CANCEL_GRACE_MS, undefined, { ref: false })]).catch(() => {})
}

async function chooseModel(agent: ClientContext, session: ActiveSession, model: string): Promise<void> {
  const setting = session.newSessionResponse.configOptions?.find(isModelSetting)
  if (!setting) throw new Ending('model-not-offered', "The agent doesn't let Studio choose a model.")
  const offered = setting.options.flatMap((entry) => ('options' in entry ? entry.options : [entry])).map(({ value }) => value)
  if (!offered.includes(model)) {
    const some = offered.slice(0, 20).join(', ') + (offered.length > 20 ? ` and ${offered.length - 20} more` : '')
    throw new Ending('model-not-offered', `The agent doesn't offer ${model}. It offers: ${some || 'nothing'}.`)
  }
  await agent.request(methods.agent.session.setConfigOption, { sessionId: session.sessionId, configId: setting.id, value: model })
}

function isModelSetting(option: SessionConfigOption): option is SessionConfigOption & { type: 'select' } {
  return option.type === 'select' && option.category === 'model'
}

const NEEDS_SIGN_IN = -32000

function endingFor({ code, message, data }: RequestError): Ending {
  if (code === NEEDS_SIGN_IN) return new Ending('needs-sign-in', `The agent needs you to sign in first. It said: ${message}`)
  const more = data === undefined || data === null ? '' : `\n${typeof data === 'string' ? data : JSON.stringify(data)}`
  return new Ending('agent-error', message + more)
}
