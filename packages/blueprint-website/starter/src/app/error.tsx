'use client'

import { useEffect } from 'react'
import { Button, Page } from '@/ui'

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error instanceof Error ? error : new Error(String(error))), [error])
  return <Page title="Something went wrong" intro="What you saved before is still there." action={<Button onClick={retry}>Try again</Button>} />
}
