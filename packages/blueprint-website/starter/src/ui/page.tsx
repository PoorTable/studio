import type { ReactNode } from 'react'
import styles from './page.module.css'

/**
 * What is between the header and the footer: `<Page title="Your habits" intro="…">…</Page>`.
 * Every page has one, and the link "Skip to content" leads to it. Leave out `title` when it starts with a `Hero`, which has the main heading then.
 */
export function Page({ title, intro, action, children }: { title?: string; intro?: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className={styles.page}>
      {title && (
        <div className={styles.top}>
          <div className={styles.words}>
            <h1>{title}</h1>
            {intro && <p className={styles.intro}>{intro}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </main>
  )
}

/** A part of a page: `<Section title="This week" action={<Button …/>}>…</Section>`. Keeps the same distances everywhere. */
export function Section({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section}>
      {title && <div className={styles.heading}><h2>{title}</h2>{action}</div>}
      <div className={styles.content}>{children}</div>
    </section>
  )
}

/** Two sections next to each other on a wide screen, and below each other on a phone: `<Columns><Section …/><Section …/></Columns>` */
export function Columns({ children }: { children: ReactNode }) {
  return <div className={styles.columns}>{children}</div>
}
