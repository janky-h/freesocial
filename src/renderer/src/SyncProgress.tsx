import type { ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Circle, LoaderCircle } from 'lucide-react'
import type { Locale, PreviewProgress } from '../../shared/types'
import { state, t } from './state'

type Labels<K extends string> = Record<K, Record<Locale, string>>

export function observeSync<K extends string>(
  scope: { workspace: string; id: string; instance: string; requestId: string; jobId: string },
  labels: Labels<K>,
  update: (change: { step: K; detail?: string } | { preview: PreviewProgress }) => void
) {
  const { workspace, id, instance, requestId, jobId } = scope
  const off = window.social.on((event) => {
    if (event.type === 'account-sync-preview') {
      if (
        event.brand === workspace &&
        event.account === id &&
        event.requestId === requestId &&
        event.jobId === jobId
      )
        update({ preview: event.progress })
      return
    }
    if (event.type !== 'jobs') return
    const job = event.jobs.find(
      (j) => j.id === jobId && j.account === id && j.brand === workspace && j.instance === instance
    )
    const step = job?.steps?.at(-1)
    if (step && Object.hasOwn(labels, step.key)) update({ step: step.key as K, detail: step.detail })
  })
  return off
}

export function SyncTimeline<K extends string>({
  heading,
  steps,
  labels,
  step,
  running,
  failure,
  warning,
  detail
}: {
  heading?: string
  steps: K[]
  labels: Labels<K>
  step: K
  running: boolean
  failure?: string
  warning?: K
  detail?: (key: K) => ReactNode
}) {
  const locale = state((s) => s.data!.locale)
  const current = steps.indexOf(step)
  return (
    <div className="openingTimeline">
      <h3>{heading ?? t('Sync progress', '同步进度')}</h3>
      {steps.map((key, index) => (
        <div
          className="row"
          key={key}
          data-step={key}
          aria-current={index === current && running ? 'step' : undefined}
        >
          {index > current ? (
            <Circle className="syncWaiting" />
          ) : index === current && failure ? (
            <AlertCircle className="openFailed" />
          ) : index === current && running ? (
            <LoaderCircle className="spin" />
          ) : key === warning ? (
            <AlertCircle className="syncWarning" />
          ) : (
            <CheckCircle2 className="openSuccess" />
          )}
          <span className="push">{labels[key][locale]}</span>
          {detail?.(key)}
        </div>
      ))}
    </div>
  )
}
