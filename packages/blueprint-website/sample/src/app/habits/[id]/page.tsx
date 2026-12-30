import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Page } from '@/ui'
import { DeleteHabit, findHabit } from '@/features/habits'

type Props = PageProps<'/habits/[id]'>

async function habitOf({ params }: Props) {
  const { id } = await params
  return findHabit(Number(id)) ?? notFound()
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await habitOf(props)).name }
}

export default async function HabitPage(props: Props) {
  const { id, name } = await habitOf(props)
  return <Page title={name} action={<DeleteHabit id={id} name={name} />} />
}
