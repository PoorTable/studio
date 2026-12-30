import type { ReactNode } from 'react'
import styles from './table.module.css'

/**
 * `<Table caption="Opening hours" columns={['Day', 'Hours']} rows={[['Monday', '9 to 5']]} />`
 *
 * The first cell of a row is its heading. Put `{ label: 'Price', align: 'end' }` for a column of numbers.
 */
export function Table({ caption, columns, rows }: {
  caption: string
  columns: (string | { label: string; align: 'end' })[]
  rows: ReactNode[][]
}) {
  const heads = columns.map((column) => (typeof column === 'string' ? { label: column, align: 'start' as const } : column))
  return (
    <div className={styles.frame} role="region" aria-label={caption} tabIndex={0}>
      <table className={styles.table}>
        <caption>{caption}</caption>
        <thead>
          <tr>{heads.map(({ label, align }) => <th key={label} scope="col" className={styles[align]}>{label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((cells, index) => (
            <tr key={index}>
              {cells.map((cell, column) => {
                const className = styles[heads[column]?.align ?? 'start']
                return column === 0 ? <th key={column} scope="row" className={className}>{cell}</th> : <td key={column} className={className}>{cell}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
