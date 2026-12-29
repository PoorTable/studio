import { Dialog, Form, TextField } from '@/ui'
import { addHabit, deleteHabit } from './actions'

export const AddHabit = () => (
  <Form action={addHabit} submit="Add habit">
    <TextField name="name" label="Name" hint="Such as: Water the plants" required />
  </Form>
)

export function DeleteHabit({ id, name }: { id: number; name: string }) {
  return (
    <Dialog button="Delete" title={`Delete ${name}?`} kind="danger">
      <p>The days it was done go with it.</p>
      <Form action={deleteHabit.bind(null, id)} submit="Delete it" kind="danger" />
    </Dialog>
  )
}
