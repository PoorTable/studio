'use server'

import type { FormState } from '@/ui'

export async function save(_: FormState, data: FormData): Promise<FormState> {
  if (data.get('name')) return { message: 'Saved.' }
  return { errors: { name: 'Enter a name.', day: 'Pick a day after today.', agree: 'Agree to go on.' } }
}
