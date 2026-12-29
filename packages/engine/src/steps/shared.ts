import { toYaml } from '@studio/project'
import type { Part } from '../packets.ts'
import type { AppRecord, TaskRecord } from '../record.ts'

/** What no blueprint can build yet, so nobody asks for it or promises it. */
export const LIMITS = "Sign-in, payments, sending email and connections to outside services aren't possible yet."

/** What the user wants, in their own words. A change comes with what exists. */
export function ideaParts({ idea, request, brief, cutShort }: AppRecord): Part[] {
  if (request === null) return [{ title: 'The idea', from: 'the user', text: idea, must: true }]
  return [
    { title: 'The change to make', from: 'the user', text: request, must: true },
    { title: cutShort ? 'The brief as it is now, of which some is not built yet' : 'The brief of the finished product', from: 'the user', text: brief ? toYaml(brief) : idea, must: true },
  ]
}

export function answersPart({ questions }: AppRecord): Part {
  return {
    title: 'What was asked, and the answers', from: 'the user', must: true,
    text: questions.filter(({ open }) => !open).map(({ question, answer }) => `${question.topic}: ${question.question}\n${answer ?? `You decide. (Studio takes: ${question.suggestion})`}`).join('\n\n'),
  }
}

export function componentsPart(components: { name: string; use: string }[]): Part {
  return { title: 'Shared components that exist', from: 'the project', text: components.map(({ name, use }) => `- ${name}: ${use}`).join('\n') }
}

/** What the user or a comparison with the brief has settled since the plan was made. */
export function notesPart(notes: TaskRecord['notes']): Part[] {
  const from = (who: 'user' | 'agent') => notes.filter((note) => note.from === who).map(({ text }) => text).join('\n')
  return [
    { title: 'What the user added', from: 'the user', text: from('user'), must: true },
    { title: 'What a comparison of the tests with the brief said', from: 'an agent', text: from('agent'), must: true },
  ]
}
