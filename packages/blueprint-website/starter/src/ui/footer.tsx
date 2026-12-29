import NextLink from 'next/link'
import styles from './footer.module.css'

/** `<Footer text="Open Tuesday to Sunday" links={[{ href: '/imprint', label: 'Imprint' }]} />` */
export function Footer({ text, links = [] }: { text: string; links?: { href: string; label: string }[] }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.inside}>
        <p>{text}</p>
        {links.length > 0 && (
          <ul>
            {links.map(({ href, label }) => <li key={href}><NextLink href={href}>{label}</NextLink></li>)}
          </ul>
        )}
      </div>
    </footer>
  )
}
