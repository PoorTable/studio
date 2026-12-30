import type { Metadata } from 'next'
import { Button, Page } from '@/ui'

export const metadata: Metadata = { title: 'Page not found' }

export default function NotFound() {
  return <Page title="This page doesn't exist" intro="The address may be wrong, or the page is gone." action={<Button href="/">Go to the start</Button>} />
}
