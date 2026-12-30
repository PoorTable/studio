import type { ComponentProps, ReactNode } from 'react'
import NextLink from 'next/link'
import styles from './button.module.css'

type Kind = 'primary' | 'secondary' | 'quiet' | 'danger'
type Look = { kind?: Kind; children: ReactNode }
type ButtonProps = Look & { href?: undefined } & Omit<ComponentProps<'button'>, 'className' | 'style'>
type LinkProps = Look & { href: string }

/**
 * `<Button kind="secondary" onClick={…}>Cancel</Button>`, or with `href` for a link that looks like one.
 * Kinds: primary (one for each page), secondary, quiet, danger. A `Form` has its own submit button.
 */
export function Button({ kind = 'primary', ...props }: ButtonProps | LinkProps) {
  const className = `${styles.button} ${styles[kind]}`
  if (props.href !== undefined) return <NextLink {...props} className={className} />
  return <button type="button" {...props} className={className} />
}
