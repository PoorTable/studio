// A stand-in for real agents, so tests need no AI account. It follows the steps in FAKE_SCRIPT.
import { agent, methods, ndJsonStream, PROTOCOL_VERSION, RequestError, type SessionConfigOption } from '@agentclientprotocol/sdk'
import { spawnSync } from 'node:child_process'
import { Readable, Writable } from 'node:stream'

export type Step =
  | { say: string }
  | { run: string[] }
  | { ask: string }
  | { cost: number }
  | { needSignIn: true }
  | { fail: string }
  | { exit: number }
  | { hang: true }
  | { waitForCancel: true }
  | { stop: 'max_tokens' | 'refusal' }
  | { noise: string }

const script: Step[] = JSON.parse(process.env.FAKE_SCRIPT ?? '[]')
let model = 'fake/small'
const cancelled = Promise.withResolvers<void>()

const configOptions = (): SessionConfigOption[] => [{
  type: 'select', id: 'the-model', name: 'Model', category: 'model', currentValue: model,
  options: [{ group: 'fake', name: 'Fake', options: ['fake/small', 'fake/large'].map((value) => ({ value, name: value })) }],
}]

agent({ name: 'fake' })
  .onRequest(methods.agent.initialize, () => ({ protocolVersion: PROTOCOL_VERSION, agentCapabilities: {} }))
  .onRequest(methods.agent.session.new, () => ({ sessionId: 's1', configOptions: configOptions() }))
  .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
    if (typeof params.value === 'string') model = params.value
    return { configOptions: configOptions() }
  })
  .onNotification(methods.agent.session.cancel, () => cancelled.resolve())
  .onRequest(methods.agent.session.prompt, async ({ params: { sessionId }, client }) => {
    const say = (text: string) => client.notify(methods.client.session.update, {
      sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: text.replace('$MODEL', model) } },
    })
    for (const step of script) {
      if ('say' in step) await say(step.say)
      if ('run' in step) {
        const { error } = spawnSync(step.run[0]!, step.run.slice(1), { stdio: 'ignore' })
        if (error) throw new RequestError(-32603, `could not start ${step.run[0]}: ${error.message}`)
      }
      if ('ask' in step) {
        const { outcome } = await client.request(methods.client.session.requestPermission, {
          sessionId,
          toolCall: { toolCallId: 't1', title: 'Edit', kind: 'edit', locations: [{ path: step.ask }] },
          options: [{ optionId: 'y', name: 'Yes', kind: 'allow_once' }, { optionId: 'n', name: 'No', kind: 'reject_once' }],
        })
        await say(outcome.outcome === 'selected' && outcome.optionId === 'y' ? 'allowed' : 'denied')
      }
      if ('cost' in step) {
        await client.notify(methods.client.session.update, {
          sessionId, update: { sessionUpdate: 'usage_update', used: 1, size: 1000, cost: { amount: step.cost, currency: 'USD' } },
        })
      }
      if ('needSignIn' in step) throw new RequestError(-32000, 'Authentication required')
      if ('fail' in step) throw new RequestError(-32603, step.fail)
      if ('exit' in step) {
        console.error('something broke')
        process.exit(step.exit)
      }
      if ('hang' in step) await new Promise(() => {})
      if ('waitForCancel' in step) {
        await cancelled.promise
        await say('stopping')
        return { stopReason: 'cancelled' }
      }
      if ('noise' in step) process.stdout.write(`${step.noise}\n`)
      if ('stop' in step) return { stopReason: step.stop }
    }
    return { stopReason: 'end_turn' }
  })
  .connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>))
