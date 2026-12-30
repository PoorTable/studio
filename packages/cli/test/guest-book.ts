// The guest book that the scripted agents of the slow tests build: real work for a site with one page.
export const colors = {
  background: '#ffffff', surface: '#e6efe9', text: '#11301f', 'text-muted': '#47604f', border: '#b5c9bc', primary: '#0c6b43', 'on-primary': '#ffffff',
  accent: '#e58a00', 'on-accent': '#11301f', danger: '#a3271a', 'on-danger': '#ffffff', success: '#0c6b43', focus: '#b35f00',
}
export const direction = { name: 'Garden gate', idea: 'Plain and green, like the path to the door.', productName: 'Rose Cottage', voice: ['Warm and short.'], colors, fonts: { heading: 'Nunito', body: 'Nunito' }, corners: 'soft', density: 'normal' }

/** The acceptance tests for R1. */
export const TESTS = `import { expect, test } from '../support'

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

/** With `refusesNobody`, a guest without a name is let in, which R1.2 forbids. */
export const site = (refusesNobody: boolean): Record<string, string> => ({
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
