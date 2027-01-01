import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, X } from 'lucide-react'
import { get, state, set, t } from './state'

type Props = {
  title: string
  close: () => void
  children: ReactNode
  actions?: ReactNode
  size?: 'normal' | 'wide' | 'editor'
  focus?: string
}
export function Drawer({ title, close, children, actions, size = 'normal', focus }: Props) {
  const id = useId(),
    ref = useRef<HTMLDialogElement>(null)
  const { busy, notice, error } = state()
  useLayoutEffect(() => {
    const panel = ref.current!
    const caller = document.activeElement
    set({ notice: '', error: false })
    if (panel.showModal) panel.showModal()
    else panel.setAttribute('open', '')
    const target = panel.querySelector<HTMLElement>(
      focus || 'input:not([readonly]):not([type=checkbox]),textarea:not([readonly]),select'
    )
    target?.focus({ preventScroll: true })
    return () => {
      panel.close?.()
      if (caller instanceof HTMLElement && caller.isConnected) caller.focus({ preventScroll: true })
      else document.querySelector<HTMLElement>('.brand > button')?.focus({ preventScroll: true })
    }
  }, [])
  function dismiss() {
    if (get().busy) return
    if (get().error) set({ notice: '', error: false })
    close()
  }
  return createPortal(
    <dialog
      ref={ref}
      className={'drawer ' + size}
      aria-labelledby={id}
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === ref.current && e.clientX < ref.current.getBoundingClientRect().left) dismiss()
      }}
    >
      <div className="drawerTitle">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="bare"
          aria-label={t('Close', '关闭')}
          disabled={busy}
          onClick={dismiss}
        >
          <X />
        </button>
      </div>
      <div className="drawerContent" inert={busy}>
        {children}
      </div>
      {notice && (
        <div
          className={error ? 'drawerMessage problem' : 'drawerMessage'}
          role={error ? 'alert' : 'status'}
        >
          {notice}
          <button
            className="bare"
            aria-label={t('Dismiss', '关闭提示')}
            onClick={() => set({ notice: '', error: false })}
          >
            <X />
          </button>
        </div>
      )}
      {busy && (
        <div className="drawerActions" role="status">
          <span>{t('Working…', '处理中…')}</span>
          <button onClick={() => window.social.cancel()}>{t('Stop request', '停止请求')}</button>
        </div>
      )}
      {actions && (
        <div className="drawerActions" hidden={busy} inert={busy}>
          <button type="button" onClick={dismiss}>
            {t('Cancel', '取消')}
          </button>
          {actions}
        </div>
      )}
    </dialog>,
    document.body
  )
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  close,
  onConfirm
}: {
  title: string
  message: string
  confirmLabel: string
  close: () => void
  onConfirm: () => Promise<void> | void
}) {
  const titleId = useId()
  const descId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const { busy } = state()

  useLayoutEffect(() => {
    const dialog = ref.current!
    const caller = document.activeElement
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')
    dialog.querySelector<HTMLElement>('button[data-cancel]')?.focus({ preventScroll: true })
    return () => {
      dialog.close?.()
      if (caller instanceof HTMLElement && caller.isConnected) caller.focus({ preventScroll: true })
    }
  }, [])

  function dismiss() {
    if (get().busy) return
    close()
  }

  return createPortal(
    <dialog
      ref={ref}
      className="confirmDialog"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === ref.current) {
          const rect = ref.current.getBoundingClientRect()
          if (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
          )
            dismiss()
        }
      }}
    >
      <div className="confirmDialogHead">
        <span className="confirmWarnIcon" aria-hidden>
          <AlertTriangle />
        </span>
        <div>
          <h2 id={titleId}>{title}</h2>
          <p id={descId}>{message}</p>
        </div>
      </div>
      <div className="confirmDialogActions">
        <button type="button" data-cancel="" disabled={busy} onClick={dismiss}>
          {t('Cancel', '取消')}
        </button>
        <button type="button" className="danger" disabled={busy} onClick={() => void onConfirm()}>
          {confirmLabel}
        </button>
      </div>
    </dialog>,
    document.body
  )
}
