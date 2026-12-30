import { Avatar, Badge, Button, Card, CardGrid, Checkbox, Columns, EmptyState, Form, Hero, Link, List, ListItem, Page, Section, Select, Status, Table, Tabs, TextArea, TextField } from '@/ui'
import { save } from './actions'

export default function Components() {
  return (
    <Page>
      <Hero title="Every component" text="In one place, to look at." button={{ href: '/', label: 'Go to today' }} />
      <Section title="Words" action={<Link href="/">See all</Link>}>
        <List>
          <ListItem title="Buttons" note="All kinds" done action={<><Button>Primary</Button><Button kind="secondary">Secondary</Button><Button kind="quiet">Quiet</Button><Button kind="danger">Danger</Button><Button disabled>Off</Button></>} />
          <ListItem title="Ana Lima" done={false} action={<Avatar name="Ana Lima" />} />
        </List>
        <p><Badge>Plain</Badge> <Badge kind="accent">New</Badge> <Badge kind="success">Open</Badge> <Badge kind="danger">Late</Badge></p>
        <Status>We close at five today.</Status>
        <Status kind="success">Saved.</Status>
        <Status kind="problem">That didn&apos;t work. Try again.</Status>
      </Section>
      <Columns>
        <Section title="Form">
          <Form action={save} submit="Save it">
            <TextField name="name" label="Name" hint="As on your card" required />
            <Select name="day" label="Day" options={['Monday', 'Tuesday']} required />
            <TextArea name="text" label="Message" />
            <Checkbox name="agree" label="I agree to the terms" />
          </Form>
        </Section>
        <Section title="Table and tabs">
          <Table caption="Opening hours" columns={['Day', 'Hours', { label: 'Price', align: 'end' }]} rows={[['Monday', '9 to 5', '€ 4.50'], ['Tuesday', '10 to 6', '€ 12.00']]} />
          <Tabs label="Weeks" tabs={[{ name: 'This week', content: <p>Three of five done.</p> }, { name: 'Last week', content: <p>All done.</p> }]} />
          <EmptyState title="Nothing here" action={<Button kind="secondary">Add one</Button>}>Add the first one.</EmptyState>
        </Section>
      </Columns>
      <Section title="Cards">
        <CardGrid><Card title="Bread" href="/">Baked every morning.</Card><Card title="Cakes">On Saturdays only.</Card></CardGrid>
      </Section>
    </Page>
  )
}
