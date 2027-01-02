import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { get, state, set, t } from './state'
export { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog'

type Props = {
  title: string
  close: () => void
  children: ReactNode
  actions?: ReactNode
  size?: 'normal' | 'wide' | 'editor'
  dismissDisabled?: boolean
  focus?: string
}
export function Drawer({
  title,
  close,
  children,
  actions,
  size = 'normal',
  focus,
  dismissDisabled
}: Props) {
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
    if (get().busy || dismissDisabled) return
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
          disabled={busy || dismissDisabled}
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
