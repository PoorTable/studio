import type { ReactNode } from 'react'
import NextLink from 'next/link'
import styles from './link.module.css'

/** `<Link href="/about">About us</Link>`. For pages of this site and for other sites. */
export function Link({ href, children }: { href: string; children: ReactNode }) {
  if (/^https?:/.test(href)) return <a href={href} rel="noreferrer" className={styles.link}>{children}</a>
  return <NextLink href={href} className={styles.link}>{children}</NextLink>
}
