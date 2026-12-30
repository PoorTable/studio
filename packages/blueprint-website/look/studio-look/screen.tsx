'use client'

import type { ReactNode } from 'react'
import { Card, CardGrid, Columns, Footer, Form, Header, Hero, List, ListItem, Page, Section, TextArea, TextField, type Brand } from '@/ui'
import type { ScreenPart } from './parts'

const LONG = /message|note|comment|text|about|story/i
const HERE = '#main'

/** The key screen, made from the shared components. */
export function Screen({ brand, parts }: { brand: Brand; parts: ScreenPart[] }) {
  const has = (part: ScreenPart['part']) => parts.some((each) => each.part === part)
  return (
    <>
      {parts.map((each, index) => each.part === 'header' && <Header key={index} brand={brand} links={each.links.map((label, link) => ({ href: `${HERE}-${link}`, label }))} />)}
      <Page title={has('hero') ? undefined : brand.name}>
        {inColumns(parts).map(([first, second], index) => (second
          ? <Columns key={index}><Part {...first!} brand={brand} /><Part {...second} brand={brand} /></Columns>
          : <Part key={index} {...first!} brand={brand} />))}
      </Page>
      {parts.map((each, index) => each.part === 'footer' && <Footer key={index} text={each.text} />)}
    </>
  )
}

/** Puts a form next to the list or text before it, as a real page would. */
function inColumns(parts: ScreenPart[]): ScreenPart[][] {
  const rows: ScreenPart[][] = []
  for (const each of parts) {
    const before = rows.at(-1)
    if (each.part === 'form' && before?.length === 1 && (before[0]!.part === 'list' || before[0]!.part === 'text')) before.push(each)
    else rows.push([each])
  }
  return rows
}

function Part(props: ScreenPart & { brand: Brand }): ReactNode {
  switch (props.part) {
    case 'hero': return <Hero brand={props.brand} title={props.title} text={props.text} button={props.button ? { href: HERE, label: props.button } : undefined} />
    case 'cards': return <Section><CardGrid>{props.items.map(({ title, text }, index) => <Card key={index} title={title}><p>{text}</p></Card>)}</CardGrid></Section>
    case 'list': return <Section title={props.title}><List>{props.items.map((item, index) => <ListItem key={index} {...item} />)}</List></Section>
    case 'form': return (
      <Section title={props.title}>
        <Form submit={props.button} action={async () => ({})}>
          {props.fields.map((label, index) => (LONG.test(label) ? <TextArea key={index} name={`field${index}`} label={label} required /> : <TextField key={index} name={`field${index}`} label={label} required />))}
        </Form>
      </Section>
    )
    case 'text': return <Section title={props.title}>{props.text.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</Section>
    default: return null
  }
}
