'use client'

import { Field, type FieldProps } from './field'

/** `<TextField name="email" label="Email" type="email" required />`. Types: text, email, tel, url, number, date, time, search, password. */
export function TextField({ type = 'text', defaultValue, autoComplete, ...field }: FieldProps & {
  type?: 'text' | 'email' | 'tel' | 'url' | 'number' | 'date' | 'time' | 'search' | 'password'
  defaultValue?: string | number
  autoComplete?: string
}) {
  return <Field {...field}>{(control) => <input {...control} type={type} defaultValue={defaultValue} autoComplete={autoComplete} />}</Field>
}
