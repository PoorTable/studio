import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { listen, tempFolder } from '../../boundary/test/helpers.ts'
import { runJob, type Job, type Launch } from '../src/index.ts'
import type { Step } from './fake-agent.ts'

export const repository = resolve(import.meta.dirname, '../../..')

/** Starts the fake agent with a script. */
export function fakeLaunch(agentHome: string, script: Step[] | Record<string, Step[]>, { env, ...changes }: Partial<Launch> = {}): Launch {
  return {
    command: [process.execPath, join(import.meta.dirname, 'fake-agent.ts')], readable: [repository], hosts: [], agentHome, secrets: [],
    env: { FAKE_SCRIPT: JSON.stringify(script), ...env },
    ...changes,
  }
}

export function fakeJobs(t: TestContext) {
  const root = tempFolder(t)
  const [copy, outside, agentHome] = [join(root, 'copy'), join(root, 'outside'), join(root, 'agent')]
  for (const path of [copy, outside, agentHome]) mkdirSync(path)
  const job = (script: Step[], changes: Partial<Job & Launch> = {}) =>
    runJob({ workingCopy: copy, prompt: 'go', timeLimitMs: 20_000, allowPackages: false, ...changes }, fakeLaunch(agentHome, script, changes))
  return { copy, outside, agentHome, job }
}

/** Answers Studio's own questions like Ollama or LM Studio. `/api/show` is Ollama's question about one model. */
export function modelServerSaying(t: TestContext, replies: Record<string, unknown>): Promise<number> {
  return listen(t, createServer(async (request, response) => {
    let body = ''
    for await (const part of request.setEncoding('utf8')) body += part
    const reply = replies[request.method === 'POST' ? `${request.url} ${JSON.parse(body).model}` : request.url!]
    response.writeHead(reply ? 200 : 404).end(JSON.stringify(reply ?? {}))
  }))
}
