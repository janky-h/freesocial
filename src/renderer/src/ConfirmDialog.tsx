import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Info, ShieldCheck, X } from 'lucide-react'
import { platforms, toolMarks, tools } from '../../shared/catalog'
import type { ConfirmDetail, ConfirmPrompt } from '../../shared/types'
import { AssetThumbnail } from './AssetThumbnail'
import { DS, Logo, Model, Tool } from './Identity'
import { get, state, t } from './state'

export type ConfirmDialogProps = ConfirmPrompt & {
  dismissLabel?: string
  allowWhileBusy?: boolean
  close: () => void
  onConfirm: () => Promise<void> | void
}

export function ConfirmDialog({
  title,
  message,
  details,
  targets,
  preview,
  note,
  platform,
  tool,
  tone = 'danger',
  confirmLabel,
  cancelLabel,
  dismissLabel,
  allowWhileBusy = false,
  close,
  onConfirm
}: ConfirmDialogProps) {
  const titleId = useId()
  const descId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const { busy } = state()
  const locale = state((s) => s.data?.locale ?? 'en')
  const [submitting, setSubmitting] = useState(false)

  const [loaded, markLoaded] = useState<string[]>([])
  const awaitingImages = details?.some((row) => row.imageId && !loaded.includes(row.imageId))
  const disabled = submitting || (!allowWhileBusy && busy)
  const rich = Boolean(targets?.length || details?.length || preview || note)
  const matchedPlatform = platform ? platforms.find((p) => p.id === platform) : undefined
  const matchedTool = !matchedPlatform && tool ? tools.find((item) => item.id === tool) : undefined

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
    if (submitting || (!allowWhileBusy && get().busy)) return
    close()
  }

  async function confirmAction() {
    if (disabled || awaitingImages) return
    setSubmitting(true)
    try {
      await onConfirm()
    } finally {
      setSubmitting(false)
    }
  }

  const badgeClass =
    matchedPlatform || matchedTool
      ? 'confirmDialogBadge brand'
      : tone === 'danger'
        ? 'confirmDialogBadge danger'
        : tone === 'warn'
          ? 'confirmDialogBadge warn'
          : 'confirmDialogBadge primary'

  return createPortal(
    <dialog
      ref={ref}
      className={'confirmDialog' + (rich ? ' rich' : '')}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={message ? descId : undefined}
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
      <div className="confirmDialogHeader">
        <span
          className={badgeClass}
          title={matchedPlatform?.name[locale] || matchedTool?.name}
          aria-hidden={!matchedPlatform && !matchedTool}
        >
          {matchedPlatform ? (
            <Logo mark={{ color: matchedPlatform.logo.color, paths: [matchedPlatform.logo.path] }} />
          ) : matchedTool ? (
            <Logo mark={toolMarks[matchedTool.logo]} />
          ) : tone === 'primary' ? (
            <ShieldCheck />
          ) : (
            <AlertTriangle />
          )}
        </span>
        <div className="confirmDialogHeading">
          <h2 id={titleId}>{title}</h2>
          {message && (
            <p id={descId} className="confirmDialogSubtitle">
              {message}
            </p>
          )}
        </div>
        <button
          type="button"
          className="iconBtn confirmDialogClose"
          aria-label={t('Close', '关闭')}
          disabled={disabled}
          onClick={dismiss}
        >
          <X />
        </button>
      </div>

      {rich && (
        <div className="confirmDialogBody">
          {targets && targets.length > 0 && (
            <div
              className={
                'confirmCard' + (targets.some((x) => x.content !== undefined) ? ' reviewed' : '')
              }
            >
              <div className="confirmSectionLabel">
                {targets.length > 1
                  ? t(`Target accounts (${targets.length})`, `目标账号（${targets.length}）`)
                  : t('Target account', '目标账号')}
              </div>
              <div className="confirmTargets">
                {targets.map((item, index) => {
                  const p = platforms.find((entry) => entry.id === item.platform)
                  const key = `${item.platform}:${item.label}:${index}`
                  const header = (
                    <div key={key} className="confirmTargetRow">
                      <span className="confirmTargetIdentity" title={p?.name[locale]}>
                        {p && <Logo mark={{ color: p.logo.color, paths: [p.logo.path] }} />}
                        <span className="confirmTargetText">
                          <bdi className="confirmTargetName">{item.label}</bdi>
                          {p && <small className="confirmTargetPlatform">{p.name[locale]}</small>}
                        </span>
                      </span>
                      <span className="confirmTargetRight">
                        {item.badge && <span className="confirmBadgePill">{item.badge}</span>}
                        {item.meta && <small className="confirmTargetMeta">{item.meta}</small>}
                      </span>
                    </div>
                  )
                  if (item.content === undefined) return header
                  return (
                    <div key={key} className="confirmReviewed">
                      {header}
                      <div className="confirmReviewedContent">{item.content}</div>
                      {item.details?.map((row, i) => (
                        <DetailRow key={i} row={row} />
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {details && details.length > 0 && (
            <div className="confirmCard confirmDetails">
              {details.map((row, index) => (
                <DetailRow
                  key={`${row.label}:${index}`}
                  row={row}
                  onReady={(id) => markLoaded((old) => (old.includes(id) ? old : [...old, id]))}
                />
              ))}
            </div>
          )}

          {preview && (
            <div className="confirmPreviewBox">
              <div className="confirmSectionLabel">{t('Content preview', '内容预览')}</div>
              <div className="confirmPreview">{preview}</div>
            </div>
          )}

          {note && (
            <div className="confirmNote">
              <Info aria-hidden />
              <span>{note}</span>
            </div>
          )}
        </div>
      )}

      <div className="confirmDialogActions">
        <button type="button" data-cancel="" disabled={disabled} onClick={dismiss}>
          {cancelLabel ?? dismissLabel ?? t('Cancel', '取消')}
        </button>
        <button
          type="button"
          className={tone === 'danger' ? 'danger' : 'primary'}
          disabled={disabled || awaitingImages}
          onClick={() => void confirmAction()}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>,
    document.body
  )
}

function DetailRow({ row, onReady }: { row: ConfirmDetail; onReady?: (id: string) => void }) {
  const locale = state((s) => s.data?.locale ?? 'en')
  const instance = state((s) => s.browser?.instances.find((i) => i.id === row.value)?.name)
  const rowPlatform = row.platform ? platforms.find((entry) => entry.id === row.platform) : undefined
  const rowTool = row.tool ? tools.find((entry) => entry.id === row.tool) : undefined
  return (
    <div className="confirmDetailRow">
      <span className="confirmDetailLabel">{row.label}</span>
      <span className={'confirmDetailValue' + (row.mono ? ' mono' : '')}>
        {row.imageId && <AssetThumbnail key={row.imageId} id={row.imageId} onReady={onReady} />}
        {rowTool ? (
          <Tool item={rowTool} />
        ) : row.model ? (
          <Model model={row.model} provider={row.provider || ''} />
        ) : rowPlatform ? (
          <span className="identity" title={rowPlatform.name[locale]}>
            <Logo
              mark={{
                color: rowPlatform.logo.color,
                paths: [rowPlatform.logo.path]
              }}
            />
            <bdi>{row.value}</bdi>
          </span>
        ) : row.browser ? (
          <span className="identity">
            <DS />
            <bdi>{instance || row.value}</bdi>
          </span>
        ) : (
          row.value
        )}
      </span>
    </div>
  )
}
