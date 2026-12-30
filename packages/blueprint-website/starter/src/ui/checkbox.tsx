'use client'

import { useContext, useId, useOptimistic, useTransition } from 'react'
import { FormContext } from './form'
import styles from './checkbox.module.css'

/**
 * In a form: `<Checkbox name="news" label="Send me news" />`. Its value in the form's data is `on` or missing.
 * Alone, saved at once: `<Checkbox label="Read" checked={isDone} onChange={setDone.bind(null, id)} />` with a
 * Server Action `(id: number, checked: boolean) => Promise<void>`.
 */
export function Checkbox({ label, ...props }: { label: string } & (
  | { name: string; defaultChecked?: boolean }
  | { checked: boolean; onChange: (checked: boolean) => Promise<void> }
)) {
  const form = useContext(FormContext)
  const ownId = useId()
  const id = 'name' in props ? `${form?.id ?? ownId}-${props.name}` : ownId
  const error = 'name' in props ? form?.errors[props.name] : undefined
  return (
    <div>
      <label htmlFor={id} className={styles.label}>
        {'name' in props
          ? <input id={id} type="checkbox" name={props.name} defaultChecked={props.defaultChecked} className={styles.box} aria-invalid={error ? true : undefined} aria-describedby={error && `${id}-error`} />
          : <SavedBox id={id} checked={props.checked} onChange={props.onChange} />}
        {label}
      </label>
      {error && <span id={`${id}-error`} className={styles.error}>{error}</span>}
    </div>
  )
}

/** Shows the change at once and goes back if it can't be saved. */
function SavedBox({ id, checked, onChange }: { id: string; checked: boolean; onChange: (checked: boolean) => Promise<void> }) {
  const [shown, setShown] = useOptimistic(checked)
  const [, startTransition] = useTransition()
  const save = (next: boolean) => startTransition(async () => {
    setShown(next)
    await onChange(next)
  })
  return <input id={id} type="checkbox" checked={shown} onChange={(event) => save(event.target.checked)} className={styles.box} />
}
