// What the scripted agent of the slow test does inside its limits: real work for a guest book with one page.
// Its first two tries at building are wrong in ways that a real agent could be wrong in.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { colors, direction, site, TESTS } from './guest-book.ts'

const prompt = process.env.FAKE_PROMPT!
const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const WRITTEN: Record<string, unknown> = {
  'question.yaml': { done: true },
  'brief.yaml': {
    name: 'Rose Cottage', idea: 'A guest book for our holiday cottage', summary: 'Guests sign a book on one page.', audience: 'Guests of the cottage',
    pages: [{ path: '/', name: 'Guest book', purpose: 'Read what guests wrote, and sign' }], data: [{ name: 'Guest', fields: ['Name'] }],
    requirements: [{
      id: 'R1', title: 'Sign the book', text: 'Guests sign with their name.', criteria: [
        { id: 'R1.1', text: 'A name that was signed is in the book and stays there', test: 'browser' },
        { id: 'R1.2', text: 'Signing without a name says that a name is needed', test: 'browser' },
        { id: 'R1.3', text: 'It feels welcoming', test: 'by-hand' },
      ],
    }],
  },
  'look.yaml': {
    directions: [direction, { ...direction, name: 'Harbour', idea: 'Blue and open.', colors: { ...colors, primary: '#1d4f9c', focus: '#1d4f9c' }, corners: 'sharp' }],
    screen: [{ part: 'header', links: ['Guest book'] }, { part: 'form', title: 'Sign the book', fields: ['Your name'], button: 'Sign' }, { part: 'footer', text: 'Come back soon.' }],
  },
  'plan.yaml': {
    tasks: [{
      id: 'T1', title: 'Guests sign the book', module: 'guests', criteria: ['R1.1', 'R1.2', 'R1.3'], details: 'Save the name of each guest and show all of them, newest first. Refuse an empty name.',
      files: ['src/app/page.tsx'], names: [{ role: 'textbox', name: 'Your name', page: '/' }, { role: 'button', name: 'Sign', page: '/' }],
    }],
  },
  'architecture.yaml': { modules: [{ name: 'guests', purpose: 'Who signed the book' }] },
  'lesson.yaml': { title: 'Shared components stay as they are', text: 'A change to a shared component is refused even when everything works. Put the style into the own feature instead.' },
  'verdict.yaml': { verdict: 'test-is-right', reason: 'The brief says so.' },
}

const wanted = [...prompt.matchAll(/What to write: `(.+?)`/g)].map(([, path]) => path!)
for (const path of wanted) write(path, WRITTEN[path] ? JSON.stringify(WRITTEN[path]) : TESTS)
if (wanted.length === 0) {
  const count = join(process.env.HOME!, 'builds')
  appendFileSync(count, 'x')
  const attempt = readFileSync(count, 'utf8').length
  for (const [path, text] of Object.entries(site(attempt === 2))) write(path, text)
  // Everything works in the first try, but it changes what belongs to all parts.
  const shared = 'src/ui/button.module.css'
  if (attempt === 1) appendFileSync(shared, '\n.root { text-transform: uppercase; }\n')
  else writeFileSync(shared, readFileSync(shared, 'utf8').replace('\n.root { text-transform: uppercase; }\n', ''))
}
