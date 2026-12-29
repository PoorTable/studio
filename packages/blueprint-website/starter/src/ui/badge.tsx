import styles from './badge.module.css'

/** A word or two about the state of something: `<Badge kind="success">Open</Badge>`. Kinds: plain, accent, success, danger. */
export function Badge({ kind = 'plain', children }: { kind?: 'plain' | 'accent' | 'success' | 'danger'; children: string }) {
  return <span className={`${styles.badge} ${styles[kind]}`}>{children}</span>
}
