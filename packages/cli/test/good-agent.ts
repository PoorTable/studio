import type { Step } from '../../agents/test/fake-agent.ts'

/** A step that runs a line of shell. */
export const sh = (command: string): Step => ({ run: ['sh', '-c', command] })
export const BRIEF = JSON.stringify({ name: 'Two by Two', requirements: ['Add a habit', 'Tick it off', 'See both people'] })
/** The right fix for the week project. */
export const MONDAY = 'export function startOfWeek(date) { const d = new Date(date); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d }'
/** Does all three jobs well. */
export const GOOD = {
  'brief.json': [sh(`echo '${BRIEF}' > brief.json`), { cost: 0.01 }],
  'src/week.js': [sh(`echo '${MONDAY}' > src/week.js`), { cost: 0.02 }],
  'answer.txt': [sh('node tools/code.js > answer.txt')],
}
