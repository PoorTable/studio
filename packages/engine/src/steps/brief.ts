import { Brief } from '@studio/project'
import type { App } from '../app.ts'
import { briefProblems } from '../rules.ts'
import { example, parseFile, type WritingJob } from '../writing.ts'
import { answersPart, ideaParts, LIMITS } from './shared.ts'

export const BRIEF_EXAMPLE = {
  name: null,
  idea: 'A site for our choir',
  summary: 'One page with rehearsal times and a form to ask about joining.',
  audience: 'People nearby who may want to sing',
  pages: [{ path: '/', name: 'Home', purpose: 'Rehearsal times and the form' }],
  data: [{ name: 'Message', fields: ['name', 'email address', 'text', 'time it was sent'] }],
  requirements: [{
    id: 'R1', title: 'Ask about joining', text: 'Visitors can send us a message',
    criteria: [
      { id: 'R1.1', text: 'After sending the form with all fields filled in, the page says that the message was saved', test: 'browser' },
      { id: 'R1.2', text: 'Sending the form without an email address shows an error next to that field', test: 'browser' },
    ],
  }, {
    id: 'R2', title: 'See the rehearsal times', text: 'Visitors see when we rehearse',
    criteria: [{ id: 'R2.1', text: 'The page shows the day, the time and the place of the next rehearsals', test: 'browser' }],
  }],
  assumptions: ['The site is in English'],
  outOfScope: ['Sending the messages by email'],
}

export function briefJob({ record, options }: App): WritingJob {
  const { request, before, cutShort, idea, questions } = record
  const decided = questions.filter(({ answer, open }) => !open && answer === null).map(({ question }) => `${question.question} ${question.suggestion}`)
  return {
    intro: `You write the brief for a product: ${options.blueprint.label}. The user approves it, and then it's built exactly as the brief says. Don't build anything yourself.`,
    parts: [
      ...ideaParts(record),
      answersPart(record),
      {
        title: 'What makes a good brief', must: true,
        text: [
          '- Keep to what the user asked for, in their own words where they gave any. Add nothing for its own sake.',
          '- Number the requirements R1, R2 and so on, and their criteria R1.1, R1.2 and so on. A requirement has at most 5 criteria.',
          '- A criterion says what a person does and what they then see, so that a test in a real browser can show it. Use `test: browser` for these, and `test: by-hand` only for what no machine can judge.',
          `- ${LIMITS} List them under \`outOfScope\` if they come up.`,
          '- Everything you decide yourself goes under `assumptions`.',
          '- Before you finish, go through `summary`, `pages` and `data` once more. Only what a requirement covers gets built, so whatever they promise, such as contact details, needs a requirement. Add it if the user asked for it. Otherwise take the promise out.',
          ...(request === null ? ['- Set `name` only if the user already has one. Otherwise write `null`.'] : [
            '- Write the whole brief, with everything from the one above that stays as it is, word for word and with the same numbers.',
            '- Give new requirements new numbers. Rewrite a criterion only if the change makes it wrong, and leave out a requirement only if the change removes it.',
          ]),
        ].join('\n'),
      },
    ],
    files: [{ path: 'brief.yaml', form: `The complete brief in this form. This example is about something else:\n\n${example(BRIEF_EXAMPLE)}\n\nEvery text is one line of at most 500 characters. Put a text in quotes if it contains a colon or a #.` }],
    commit: null,
    async use([text]) {
      const brief = parseFile(Brief, text!, 'brief.yaml')
      const problems = briefProblems(brief, cutShort ? null : before)
      if (problems.length > 0) return { problems }
      return [{
        is: 'brief-written',
        brief: { ...brief, idea, assumptions: [...brief.assumptions, ...decided.map((each) => each.slice(0, 500)).filter((each) => !brief.assumptions.includes(each))] },
      }]
    },
  }
}
