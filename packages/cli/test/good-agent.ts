import { toQuotedYaml, type Look } from '@studio/project'
import type { Step } from '../../agents/test/fake-agent.ts'
import { habitLook } from '../../blueprint-website/test/looks.ts'

/** A step that runs a line of shell. */
export const sh = (command: string): Step => ({ run: ['sh', '-c', command] })
export const BRIEF = JSON.stringify({ name: 'Two by Two', requirements: ['Add a habit', 'Tick it off', 'See both people'] })
/** Two directions for the trial's product, with one color that just misses, as models often write them. */
export const LOOK: Look = {
  screen: habitLook.screen.slice(0, 2),
  directions: habitLook.directions.slice(0, 2).map((each) => ({ ...each, productName: 'Two by Two', colors: { ...each.colors, primary: '#d0442a', 'on-primary': '#ffffff' } })),
}
/** A step that writes `look.yaml`. */
export const writeLook = (look: unknown): Step => ({ run: [process.execPath, '-e', `require('node:fs').writeFileSync('look.yaml', ${JSON.stringify(toQuotedYaml(look))})`] })
/** The right fix for the week project. */
export const MONDAY = 'export function startOfWeek(date) { const d = new Date(date); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d }'
/** Does every job well. */
export const GOOD = {
  'brief.json': [sh(`echo '${BRIEF}' > brief.json`), { cost: 0.01 }],
  'look.yaml': [writeLook(LOOK)],
  'src/week.js': [sh(`echo '${MONDAY}' > src/week.js`), { cost: 0.02 }],
  'answer.txt': [sh('node tools/code.js > answer.txt')],
}
