import { Question, type TOPICS } from '@studio/project'
import type { App } from '../app.ts'
import { MOST_QUESTIONS } from '../next.ts'
import { example, parseFile, type WritingJob } from '../writing.ts'
import { answersPart, ideaParts, LIMITS } from './shared.ts'

const COVERS: Record<(typeof TOPICS)[number], string> = {
  audience: 'who uses it, and how many people',
  tasks: 'the few things people mainly do with it',
  pages: 'which pages there are',
  content: 'what it shows and what it keeps',
  'must-haves': 'what it is useless without',
  'out-of-scope': 'what it leaves out',
  brand: 'a name, logo, colors, fonts or designs that exist already',
}

export const QUESTION_EXAMPLE = {
  done: false, topic: 'audience', question: 'Who will use it?', choices: ['Only me', 'Two people at home', 'Anyone who finds it'], suggestion: 'Two people at home',
}

export function questionJob({ record, options }: App): WritingJob {
  const { questions, request } = record
  return {
    intro: `You prepare the brief for a product: ${options.blueprint.label}. Find the one open question whose answer changes the result most, or say that nothing important is open. Don't build anything.`,
    parts: [
      ...ideaParts(record),
      answersPart(record),
      { title: 'What the brief has to cover', text: Object.entries(COVERS).map(([topic, what]) => `- ${topic}: ${what}`).join('\n'), must: true },
      {
        title: 'Which question to ask', must: true,
        text: `Ask only about what ${request === null ? 'the idea and the answers leave' : 'the requested change leaves'} open and what you can't sensibly decide yourself. Ask one thing, in plain words, without technical terms. Never repeat a question. ${LIMITS} You have asked ${questions.length} of at most ${MOST_QUESTIONS}, and fewer is better.`,
      },
    ],
    files: [{ path: 'question.yaml', form: `One question:\n\n${example(QUESTION_EXAMPLE)}\n\n\`topic\` is one of the names above. \`choices\` holds up to 4 short answers, or none. \`suggestion\` is what you would take if the user has no opinion.\n\nOr, when nothing important is open, only this line:\n\n${example({ done: true })}` }],
    commit: null,
    async use([text]) {
      const question = parseFile(Question, text!, 'question.yaml')
      if (question.done) return [{ is: 'questions-done' }]
      const isRepeated = questions.some((each) => plain(each.question.question) === plain(question.question))
      if (isRepeated) return { problems: ['This question was asked already. Ask another one, or write `done: true`.'] }
      return [{ is: 'asked', question }]
    },
  }
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
