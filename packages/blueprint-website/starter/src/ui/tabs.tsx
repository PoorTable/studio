'use client'

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import styles from './tabs.module.css'

/** `<Tabs label="Weeks" tabs={[{ name: 'This week', content: <Week /> }, { name: 'Last week', content: … }]} />` */
export function Tabs({ label, tabs }: { label: string; tabs: { name: string; content: ReactNode }[] }) {
  const id = useId()
  const [current, setCurrent] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  const onKeyDown = (event: KeyboardEvent) => {
    const last = tabs.length - 1
    const next = { ArrowRight: current === last ? 0 : current + 1, ArrowLeft: current === 0 ? last : current - 1, Home: 0, End: last }[event.key]
    if (next === undefined) return
    event.preventDefault()
    setCurrent(next)
    list.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus()
  }

  return (
    <div className={styles.tabs}>
      <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={styles.list}>
        {tabs.map(({ name }, index) => (
          <button
            key={name} type="button" role="tab" id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`}
            aria-selected={index === current} tabIndex={index === current ? 0 : -1} onClick={() => setCurrent(index)} className={styles.tab}
          >{name}</button>
        ))}
      </div>
      {tabs.map(({ name, content }, index) => (
        <div key={name} role="tabpanel" id={`${id}-panel-${index}`} aria-labelledby={`${id}-tab-${index}`} tabIndex={0} hidden={index !== current}>{content}</div>
      ))}
    </div>
  )
}
