'use client'

import { Field, type FieldProps } from './field'

/** `<Select name="day" label="Day" options={['Monday', 'Tuesday']} />`, or options such as `{ value: '3', label: 'Ana' }`. */
export function Select({ options, defaultValue, ...field }: FieldProps & {
  options: (string | { value: string; label: string })[]
  defaultValue?: string
}) {
  return (
    <Field {...field}>
      {(control) => (
        <select {...control} defaultValue={defaultValue}>
          {options.map((option) => (typeof option === 'string' ? { value: option, label: option } : option)).map(({ value, label }) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      )}
    </Field>
  )
}
