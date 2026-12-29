// Made-up websites for the preview and the looks. They run on a port of their own, as generated ones do.
import type { Direction } from '@studio/project'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { CHOIR_LOOKS, HABIT_LOOKS, PLOT_LOOK } from './looks.ts'

const RADIUS = { sharp: '0', soft: '12px', round: '20px' }

const STYLE = `
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:var(--background);color:var(--text);font:17px/1.4 var(--body);padding:clamp(18px,4vw,38px);display:flex;flex-direction:column;gap:24px}
header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px 20px}.name{display:flex;align-items:center;gap:10px;font:800 23px/1 var(--heading)}nav{display:flex;gap:18px}nav a{color:inherit;text-decoration:none}nav a[aria-current]{font-weight:800}
h1{margin:0;font:800 clamp(28px,5vw,44px)/1.05 var(--heading);letter-spacing:-.02em}p{margin:0;color:var(--text-muted);max-width:44em}
.grid{display:grid;gap:clamp(3px,.8vw,8px);align-items:center}.grid>*{min-width:0}.head{font-size:14px;text-align:center}.cell{height:40px;border-radius:var(--radius);background:var(--surface);display:flex;overflow:hidden;align-items:center;justify-content:center;font-weight:700}.cell i{flex:1;align-self:stretch}.a{background:var(--primary);color:var(--on-primary)}.b{background:var(--accent);color:var(--on-accent)}
.list{display:grid;gap:8px}.item{display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--surface);border-radius:var(--radius);padding:13px 16px;font-size:18px;font-weight:600}.item span:last-child{display:flex;gap:6px}.box{width:30px;height:30px;border-radius:calc(var(--radius)*.75)}.box:not(.a,.b){background:#fff}
.buttons{display:flex;flex-wrap:wrap;gap:10px;margin-top:auto}button{font:800 17px var(--body);border:0;border-radius:var(--radius);padding:13px 22px}
.beds{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:14px}.bed{border-radius:var(--radius);background:var(--primary);color:var(--on-primary);padding:18px;min-height:150px;display:flex;flex-direction:column;justify-content:space-between}.bed:nth-child(3n){background:var(--accent);color:var(--on-accent)}.bed b{font:800 22px/1.1 var(--heading)}.dots{letter-spacing:.35em;font-size:20px;line-height:1.2}
@media(max-width:500px){.cell{height:30px}.label{grid-column:1/-1;font-size:14px;margin-top:4px}.week{grid-template-columns:repeat(var(--columns),1fr)!important}.head.first{display:none}}`

function page(look: Direction, links: string[], here: number, body: string): string {
  const colors = Object.entries(look.colors).map(([name, color]) => `--${name}:${color}`).join(';')
  const radius = RADIUS[look.corners]
  const mark = `<svg width="38" height="30" viewBox="0 0 38 30" aria-hidden="true"><rect width="22" height="22" rx="${Number.parseInt(radius) / 2}" fill="${look.colors.primary}"/><rect x="15" y="8" width="22" height="22" rx="${Number.parseInt(radius) / 2}" fill="${look.colors.accent}"/></svg>`
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${look.productName}</title>
<style>:root{${colors};--radius:${radius};--heading:"${look.fonts.heading}","Trebuchet MS",sans-serif;--body:"${look.fonts.body}","Trebuchet MS",sans-serif}${STYLE}</style>
<header><div class="name">${mark}<span>${look.productName}</span></div><nav>${links.map((link, n) => `<a${n === here ? ' aria-current="page"' : ''}>${link}</a>`).join('')}</nav></header>${body}</html>`
}

/** Rows of cells: `1` and `2` are filled in one color, `3` in both. */
function grid(columns: string[], rows: [string, string][], write = (_kind: number) => ''): string {
  const cell = (kind: number) => (kind === 3 ? '<span class="cell"><i class="a"></i><i class="b"></i></span>'
    : write(kind) ? `<span class="cell ${['', 'a', 'b'][kind]}">${write(kind)}</span>`
      : `<span class="cell"><i class="${kind === 1 ? 'a' : ''}"></i><i class="${kind === 2 ? 'b' : ''}"></i></span>`)
  return `<div class="grid week" style="--columns:${columns.length};grid-template-columns:minmax(120px,1.7fr) repeat(${columns.length},minmax(0,1fr))"><span class="head first"></span>${columns.map((each) => `<span class="head">${each}</span>`).join('')}
${rows.map(([label, cells]) => `<span class="label">${label}</span>${[...cells].map((kind) => cell(Number(kind))).join('')}`).join('')}</div>`
}

const HABITS = ['Walk after dinner', 'Read 20 minutes', 'No phones in bed', 'Water the plants']
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const HABIT_LINKS = ['This week', 'Habits', 'History']

const habits = {
  week: (look: Direction) => page(look, HABIT_LINKS, 0, `<h1>Your week, both of you</h1>${grid(DAYS, HABITS.map((name, n) => [name, ['3313300', '1332300', '3233100', '2030300'][n]!]))}<div class="buttons"><button class="a">Tick for Ana</button><button class="b">Tick for Ben</button></div>`),
  today: (look: Direction) => page(look, HABIT_LINKS, 1, `<h1>Today, for both of you</h1><div class="list">${HABITS.map((name, n) => `<div class="item"><span>${name}</span><span><i class="box ${[1, 1, 0, 0][n] ? 'a' : ''}"></i><i class="box ${[1, 0, 1, 0][n] ? 'b' : ''}"></i></span></div>`).join('')}</div>`),
  history: (look: Direction) => page(look, HABIT_LINKS, 2, `<h1>December, by week</h1>${grid(DAYS, ['Week 1', 'Week 2', 'Week 3', 'Week 4'].map((name, n) => [name, ['3331332', '3133323', '2333133', '3323331'][n]!]))}`),
}

const choir = (look: Direction) => page(look, ['Sundays', 'Songs', 'Singers'], 0, `<h1>Who sings in January</h1><p>Two of each voice, and nobody more than twice in a row.</p>${grid(['4', '11', '18', '25'], [['Soprano', '1211'], ['Alto', '1121'], ['Tenor', '2110'], ['Bass', '1012']], (kind) => ['Free', 'Full', '1 left'][kind]!)}<div class="buttons"><button class="a">I can sing</button><button class="b">Swap a Sunday</button></div>`)

const beds = (title: string, about: string, items: [string, string, string][]) => page(PLOT_LOOK, ['Beds', 'Diary', 'Harvest'], ['Your beds', 'What you wrote', 'What came out'].indexOf(title), `<h1>${title}</h1><p>${about}</p><div class="beds">${items.map(([name, note, dots]) => `<div class="bed"><b>${name}</b><span class="dots" aria-hidden="true">${dots}</span><span>${note}</span></div>`).join('')}</div>`)
const plot = {
  beds: () => beds('Your beds', 'Six beds behind the shed. Pick one to see its year.', [['Leeks', 'Planted 2 June', '● ● ● ● ●'], ['Kale', 'Planted 14 June', '● ● ● ●'], ['Carrots', 'Sown 1 May', '● ● ● ● ● ●'], ['Garlic', 'Planted 20 October', '● ● ●'], ['Resting', 'Until March', ''], ['Pumpkins', 'Harvested', '● ●']]),
  diary: () => beds('What you wrote', 'Newest first.', [['Frost', '27 December. Covered the kale.', ''], ['Slugs', '2 November. Beer traps work.', ''], ['Garlic in', '20 October. Forty cloves.', '']]),
  harvest: () => beds('What came out', 'This year, in kilos.', [['Leeks', '6.2 kilos so far', '● ● ● ● ● ●'], ['Carrots', '4.0 kilos', '● ● ● ●'], ['Pumpkins', '11.5 kilos', '● ● ● ● ●']]),
}

/** Every page of the made-up websites, by path. */
export const SITE_PAGES: Record<string, () => string> = {
  '/twosome': () => habits.today(HABIT_LOOKS[0]!),
  '/twosome/week': () => habits.week(HABIT_LOOKS[0]!),
  '/twosome/history': () => habits.history(HABIT_LOOKS[0]!),
  '/plot-diary': plot.beds,
  '/plot-diary/diary': plot.diary,
  '/plot-diary/harvest': plot.harvest,
  ...Object.fromEntries(HABIT_LOOKS.map((look, n) => [`/look/twosome/${n}`, () => habits.week(look)])),
  ...Object.fromEntries(CHOIR_LOOKS.map((look, n) => [`/look/choir-rota/${n}`, () => choir(look)])),
}

export async function serveSites(): Promise<{ url: string; close(): void }> {
  const server = createServer((request, response) => {
    const content = SITE_PAGES[request.url!]?.()
    response.writeHead(content !== undefined ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(content ?? 'Nothing here')
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}
