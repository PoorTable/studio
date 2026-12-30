'use client'

import { Field, type FieldProps } from './field'

/** `<TextArea name="message" label="Message" rows={5} required />` */
export function TextArea({ rows = 4, defaultValue, ...field }: FieldProps & { rows?: number; defaultValue?: string }) {
  return <Field {...field}>{(control) => <textarea {...control} rows={rows} defaultValue={defaultValue} />}</Field>
}
