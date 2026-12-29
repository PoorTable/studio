'use client'

import { useContext, useId, type ReactNode } from 'react'
import { FormContext } from './form'
import styles from './field.module.css'

export interface FieldProps {
  /** The name in the form's data, and in the errors that its action returns. */
  name: string
  label: string
  /** A short explanation below the label. */
  hint?: string
  /** Fields are marked as optional unless this is set. The action has to check it. */
  required?: boolean
}

/** What a control needs to be tied to its label, its hint and its error. */
export interface ControlProps {
  id: string
  name: string
  className: string | undefined
  'aria-required': true | undefined
  'aria-invalid': true | undefined
  'aria-describedby': string | undefined
}

/** The label, hint and error around a control. Only for new kinds of fields in this folder. */
export function Field({ name, label, hint, required, children }: FieldProps & { children: (control: ControlProps) => ReactNode }) {
  const form = useContext(FormContext)
  const ownId = useId()
  const id = `${form?.id ?? ownId}-${name}`
  const error = form?.errors[name]
  const explanation = [hint, required ? undefined : 'Optional'].filter(Boolean).join(' · ')
  const describedBy = [explanation && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ')
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>{label}</label>
      {explanation && <span id={`${id}-hint`} className={styles.hint}>{explanation}</span>}
      {children({
        id,
        name,
        className: styles.control,
        'aria-required': required || undefined,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {error && <span id={`${id}-error`} className={styles.error}>{error}</span>}
    </div>
  )
}
