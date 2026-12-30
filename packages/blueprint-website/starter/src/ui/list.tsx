import type { ReactNode } from 'react'
import styles from './list.module.css'

/** `<List><ListItem title="Water the plants" note="Every Friday" action={<Button …/>} /></List>` */
export function List({ children }: { children: ReactNode }) {
  return <ul className={styles.list}>{children}</ul>
}

/** One row of a `List`. `done` shows a tick or an empty box, and says so to screen readers. To change it, use a `Checkbox` as the title. */
export function ListItem({ title, note, done, action }: { title: ReactNode; note?: ReactNode; done?: boolean; action?: ReactNode }) {
  return (
    <li className={styles.item}>
      {done !== undefined && <span role="img" aria-label={done ? 'Done' : 'Not done'} className={done ? styles.done : styles.open} />}
      <div className={styles.words}>
        <div className={styles.title}>{title}</div>
        {note && <div className={styles.note}>{note}</div>}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </li>
  )
}
