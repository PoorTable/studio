import type { ReactNode } from 'react'
import NextLink from 'next/link'
import ownBrand from './brand.json'
import { Mark, type Brand } from './logo'
import styles from './hero.module.css'

/** The start of a site or a campaign: `<Hero title="…" text="…" button={{ href: '/visit', label: 'Plan a visit' }} />`. One for each page at most. */
export function Hero({ title, text, button, brand = ownBrand, children }: {
  title: string
  text: string
  button?: { href: string; label: string }
  brand?: Brand
  children?: ReactNode
}) {
  return (
    <div className={styles.hero}>
      <div className={styles.title}><h1>{title}</h1></div>
      <div className={styles.side}>
        <p>{text}</p>
        {button && <NextLink href={button.href} className={styles.button}>{button.label}</NextLink>}
        {children}
      </div>
      <div className={styles.art}><Mark brand={brand} /></div>
    </div>
  )
}
