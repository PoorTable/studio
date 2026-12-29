'use client'

import { createContext, useCallback, useId, useRef, type ReactNode } from 'react'
import { Button } from './button'
import styles from './dialog.module.css'

/** Closes the dialog around a component. Null outside of one. */
export const DialogClose = createContext<(() => void) | null>(null)

/**
 * `<Dialog button="Delete" title="Delete this habit?" kind="danger"><Form …/></Dialog>`
 *
 * Shows a button that opens it. Closes with its Close button, with Escape, and after a `Form` in it has worked.
 */
export function Dialog({ button, title, kind = 'secondary', children }: {
  /** The text of the button that opens it. */
  button: string
  title: string
  kind?: 'primary' | 'secondary' | 'quiet' | 'danger'
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const close = useCallback(() => dialog.current?.close(), [])
  return (
    <>
      <Button kind={kind} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{button}</Button>
      <dialog ref={dialog} aria-labelledby={titleId} className={styles.dialog}>
        <div className={styles.top}>
          <h2 id={titleId} className={styles.title}>{title}</h2>
          <button type="button" aria-label="Close" onClick={close} className={styles.close}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg>
          </button>
        </div>
        <DialogClose value={close}>{children}</DialogClose>
      </dialog>
    </>
  )
}
