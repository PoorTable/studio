'use client'

import { useId, useState } from 'react'
import NextLink from 'next/link'
import { usePathname } from 'next/navigation'
import ownBrand from './brand.json'
import { Logo, type Brand } from './logo'
import styles from './header.module.css'

/**
 * `<Header links={[{ href: '/about', label: 'About' }]} />`: the logo and the links to the main pages.
 * On a phone the links are in a menu that the button "Menu" opens. The keyboard comes to a link past all this first.
 */
export function Header({ links, brand = ownBrand }: { links: { href: string; label: string }[]; brand?: Brand }) {
  const path = usePathname()
  const menuId = useId()
  // The menu belongs to the page it was opened on, so going to another one closes it.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const isOpen = openOn === path
  return (
    <header className={styles.header} onKeyDown={(event) => event.key === 'Escape' && setOpenOn(null)}>
      <a href="#main" className={styles.skip}>Skip to content</a>
      <div className={styles.inside}>
        <NextLink href="/" className={styles.home}><Logo brand={brand} /></NextLink>
        {links.length > 0 && (
          <>
            <button type="button" aria-expanded={isOpen} aria-controls={menuId} onClick={() => setOpenOn(isOpen ? null : path)} className={styles.button}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d={isOpen ? 'M3 3l10 10M13 3L3 13' : 'M1 4h14M1 12h14'} /></svg>
              Menu
            </button>
            <nav id={menuId} aria-label="Main" className={styles.menu} data-open={isOpen || undefined}>
              <ul>
                {links.map(({ href, label }) => (
                  <li key={href}><NextLink href={href} aria-current={href === path ? 'page' : undefined} onClick={() => setOpenOn(null)}>{label}</NextLink></li>
                ))}
              </ul>
            </nav>
          </>
        )}
      </div>
    </header>
  )
}
