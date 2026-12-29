import styles from './logo.module.css'

export interface Brand {
  name: string
  /** Shapes in a square of 32 by 32, each in one of the site's colors. */
  mark: { d: string; color: string }[]
}

/** The mark alone. */
export function Mark({ brand }: { brand: Brand }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      {brand.mark.map(({ d, color }) => <path key={d} d={d} fill={`var(--color-${color})`} />)}
    </svg>
  )
}

/** The mark and the name, as described in `studio/design/brand.md`. */
export function Logo({ brand }: { brand: Brand }) {
  return (
    <span className={styles.logo}>
      <Mark brand={brand} />
      {brand.name}
    </span>
  )
}
