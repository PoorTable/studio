import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Footer, Header } from '@/ui'
import brand from '@/ui/brand.json'
import { site } from './site'

/** Pages show saved data, so they're made fresh for every visit and never while building. */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: { default: brand.name, template: `%s · ${brand.name}` },
  description: site.description,
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang={site.language}>
      <body>
        <Header links={site.links} />
        {children}
        {site.footer && <Footer text={site.footer} />}
      </body>
    </html>
  )
}
