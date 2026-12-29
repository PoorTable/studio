import type { ReactNode } from 'react'
import NextLink from 'next/link'
import styles from './card.module.css'

/** Cards side by side, as many as fit: `<CardGrid><Card …/><Card …/></CardGrid>` */
export function CardGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>
}

/** `<Card title="Bread" href="/bread">Baked every morning.</Card>`. With `href`, the whole card leads there. Goes in a `Section`. */
export function Card({ title, href, children }: { title: string; href?: string; children?: ReactNode }) {
  return (
    <article className={styles.card}>
      <h3>{href ? <NextLink href={href} className={styles.link}>{title}</NextLink> : title}</h3>
      {children && <div className={styles.text}>{children}</div>}
    </article>
  )
}
