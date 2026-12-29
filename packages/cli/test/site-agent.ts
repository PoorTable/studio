// What the scripted agent of the slow test does inside its limits: real work for a guest book with one page.
// Its first two tries at building are wrong in ways that a real agent could be wrong in.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const prompt = process.env.FAKE_PROMPT!
const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const colors = {
  background: '#ffffff', surface: '#e6efe9', text: '#11301f', 'text-muted': '#47604f', border: '#b5c9bc', primary: '#0c6b43', 'on-primary': '#ffffff',
  accent: '#e58a00', 'on-accent': '#11301f', danger: '#a3271a', 'on-danger': '#ffffff', success: '#0c6b43', focus: '#b35f00',
}
const direction = { name: 'Garden gate', idea: 'Plain and green, like the path to the door.', productName: 'Rose Cottage', voice: ['Warm and short.'], colors, fonts: { heading: 'Nunito', body: 'Nunito' }, corners: 'soft', density: 'normal' }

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

const TESTS = `import { expect, test } from '../support'

test('R1.1: a signed name is in the book and stays there', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Your name' }).fill('Ada and Tom')
  await page.getByRole('button', { name: 'Sign' }).click()
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Ada and Tom' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Ada and Tom' })).toBeVisible()
})

test('R1.2: signing without a name says that a name is needed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Sign' }).click()
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveAccessibleDescription(/Enter your name/)
})
`

const site = (refusesNobody: boolean): Record<string, string> => ({
  'src/features/guests/migrations/001-guests.sql': 'CREATE TABLE guests (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n) STRICT;\n',
  'src/features/guests/guests.ts': `import { change, rows } from '@/database'

export interface Guest {
  id: number
  name: string
}

export const listGuests = (): Guest[] => rows<{ id: number; name: string }>('SELECT id, name FROM guests ORDER BY id DESC')

export function addGuest(name: string): void {
  change('INSERT INTO guests (name) VALUES (?)', name)
}
`,
  'src/features/guests/guests.test.ts': `import { expect, test } from 'vitest'
import { addGuest, listGuests } from './guests'

test('the newest guest comes first', () => {
  addGuest('Ada')
  addGuest('Tom')
  expect(listGuests().map(({ name }) => name)).toEqual(['Tom', 'Ada'])
})
`,
  'src/features/guests/actions.ts': `'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/ui'
import { addGuest } from './guests'

export async function sign(_: FormState, data: FormData): Promise<FormState> {
  const name = String(data.get('name') ?? '').trim()${refusesNobody ? " || 'Somebody'" : "\n  if (!name) return { errors: { name: 'Enter your name.' } }"}
  if (name.length > 80) return { errors: { name: 'Use at most 80 characters.' } }
  addGuest(name)
  revalidatePath('/', 'layout')
  return { message: \`Thank you, \${name}.\` }
}
`,
  'src/features/guests/guest-book.tsx': `import { EmptyState, Form, List, ListItem, TextField } from '@/ui'
import { sign } from './actions'
import type { Guest } from './guests'

export function GuestBook({ guests }: { guests: Guest[] }) {
  if (guests.length === 0) return <EmptyState title="Nobody has signed yet">Be the first.</EmptyState>
  return <List>{guests.map(({ id, name }) => <ListItem key={id} title={name} />)}</List>
}

export const SignForm = () => (
  <Form action={sign} submit="Sign">
    <TextField name="name" label="Your name" />
  </Form>
)
`,
  'src/features/guests/index.ts': "export { GuestBook, SignForm } from './guest-book'\nexport { listGuests } from './guests'\n",
  'src/app/page.tsx': `import { GuestBook, listGuests, SignForm } from '@/features/guests'
import { Page, Section } from '@/ui'

export default function Home() {
  return (
    <Page title="Guest book">
      <Section title="Sign the book"><SignForm /></Section>
      <Section title="Who was here"><GuestBook guests={listGuests()} /></Section>
    </Page>
  )
}
`,
})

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
