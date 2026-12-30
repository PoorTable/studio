'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { FormState } from '@/ui'
import { insertHabit, markDone, removeHabit } from './habits'

export async function addHabit(_: FormState, data: FormData): Promise<FormState> {
  const name = String(data.get('name') ?? '').trim()
  if (!name) return { errors: { name: 'Enter a name.' } }
  if (name.length > 60) return { errors: { name: 'Use at most 60 characters.' } }
  if (!insertHabit(name)) return { errors: { name: `There's already a habit called ${name}.` } }
  revalidatePath('/', 'layout')
  return { message: `${name} is on the list.` }
}

export async function setDone(id: number, isDone: boolean): Promise<void> {
  markDone(Number(id), isDone === true)
  revalidatePath('/', 'layout')
}

export async function deleteHabit(id: number): Promise<never> {
  removeHabit(Number(id))
  revalidatePath('/', 'layout')
  redirect('/')
}
