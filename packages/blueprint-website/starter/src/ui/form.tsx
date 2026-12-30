'use client'

import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from './button'
import { DialogClose } from './dialog'
import { Status } from './status'
import styles from './form.module.css'

/** What a form's action returns: messages by field name, or a message that it worked. */
export interface FormState {
  errors?: Record<string, string>
  message?: string
}

const START: FormState = {}

export const FormContext = createContext<{ id: string; errors: Record<string, string> } | null>(null)

/**
 * `<Form action={addHabit} submit="Add habit"><TextField name="name" label="Name" /></Form>`
 *
 * `action` is a Server Action: `(state: FormState, data: FormData) => Promise<FormState>`. Return
 * `{ errors: { name: 'Enter a name.' } }` to show an error at a field, or `{ message: 'Saved.' }`.
 * The form lists the fields with errors, keeps what was typed, and is emptied when it worked.
 */
export function Form({ action, submit, kind = 'primary', children }: {
  action: (state: FormState, data: FormData) => Promise<FormState>
  /** The text of the button. */
  submit: string
  kind?: 'primary' | 'secondary' | 'danger'
  children?: ReactNode
}) {
  const id = useId()
  const [state, send, isPending] = useActionState(action, START)
  const [labels, setLabels] = useState<Record<string, string>>({})
  const form = useRef<HTMLFormElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  const closeDialog = useContext(DialogClose)
  const errors = state.errors ?? {}
  const wrong = Object.keys(errors)

  useEffect(() => {
    if (state === START) return
    if (Object.keys(state.errors ?? {}).length > 0) {
      summary.current?.focus()
    } else {
      form.current?.reset()
      closeDialog?.()
    }
  }, [state, closeDialog])

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    // React would empty the fields after every action, also when something is wrong.
    event.preventDefault()
    if (isPending) return
    const data = new FormData(event.currentTarget)
    setLabels(labelsOf(event.currentTarget))
    startTransition(() => send(data))
  }

  return (
    <form ref={form} action={send} onSubmit={onSubmit} noValidate className={styles.form}>
      {wrong.length > 0 && (
        <div ref={summary} role="alert" tabIndex={-1} className={styles.summary}>
          <strong>{wrong.length === 1 ? 'One field needs another look:' : `${wrong.length} fields need another look:`}</strong>
          <ul>
            {wrong.map((name) => <li key={name}><a href={`#${id}-${name}`}>{labels[name] ?? name}</a></li>)}
          </ul>
        </div>
      )}
      <FormContext value={{ id, errors }}>{children}</FormContext>
      <div className={styles.end}>
        <Button type="submit" kind={kind} aria-disabled={isPending || undefined}>{submit}</Button>
        {state.message && !isPending && <Status kind="success">{state.message}</Status>}
      </div>
    </form>
  )
}

function labelsOf(form: HTMLFormElement): Record<string, string> {
  const fields = [...form.elements] as HTMLInputElement[]
  return Object.fromEntries(fields.filter(({ name, labels }) => name && labels?.[0]).map(({ name, labels }) => [name, labels![0]!.textContent]))
}
