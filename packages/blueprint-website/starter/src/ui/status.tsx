import type { ReactNode } from 'react'
import styles from './status.module.css'

/** Says how something went: `<Status kind="success">Saved.</Status>`. Kinds: success, problem, note. Screen readers read it out when it appears. */
export function Status({ kind = 'note', children }: { kind?: 'success' | 'problem' | 'note'; children: ReactNode }) {
  return <p role={kind === 'problem' ? 'alert' : 'status'} className={`${styles.status} ${styles[kind]}`}>{children}</p>
}
