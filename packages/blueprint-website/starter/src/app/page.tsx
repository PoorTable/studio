import { EmptyState, Page } from '@/ui'
import brand from '@/ui/brand.json'

export default function Home() {
  return (
    <Page title={brand.name}>
      <EmptyState title="Nothing here yet">The first feature goes into src/features, and this page shows it.</EmptyState>
    </Page>
  )
}
