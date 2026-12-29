import type { ReactNode } from 'react'
import styles from './empty-state.module.css'

/** What a list shows while it's empty: `<EmptyState title="No habits yet" action={<Button …/>}>Add the first one.</EmptyState>` */
export function EmptyState({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <p className={styles.title}>{title}</p>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}
