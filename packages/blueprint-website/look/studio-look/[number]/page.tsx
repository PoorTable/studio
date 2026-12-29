import { notFound } from 'next/navigation'
import type { ScreenPart } from '../parts'
import { Screen } from '../screen'
import look from '../look.json'
import '../look.css'

export default async function LookPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params
  const direction = look.directions[Number(number) - 1]
  if (!direction) notFound()
  return <div data-look={number}><Screen brand={direction.brand} parts={look.screen as ScreenPart[]} /></div>
}
