import { Badge, Button, Checkbox, EmptyState, List, ListItem } from '@/ui'
import { setDone } from './actions'
import type { Habit } from './habits'
import styles from './habit-list.module.css'

export function HabitList({ habits }: { habits: Habit[] }) {
  if (habits.length === 0) return <EmptyState title="No habits yet">Add the first one below.</EmptyState>
  return (
    <div className={styles.list}>
      <List>
        {habits.map(({ id, name, isDone }) => (
          <ListItem
            key={id}
            title={<Checkbox label={name} checked={isDone} onChange={setDone.bind(null, id)} />}
            note={isDone && <Badge kind="success">Done today</Badge>}
            action={<Button kind="quiet" href={`/habits/${id}`}>Open</Button>}
          />
        ))}
      </List>
    </div>
  )
}
