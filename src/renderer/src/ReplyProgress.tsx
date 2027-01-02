import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import {
  replyDraftLane,
  replyJobId,
  replySteps,
  draftSteps,
  deliverySteps,
  type ReplyStep
} from '../../shared/replyProgress'
import type { PreviewProgress, Code } from '../../shared/types'
import { AccountPreview } from './AccountPreview'
import { AccountName } from './Identity'
import { Identity, type ReplyTarget } from './Social'
import { observeSync, SyncTimeline } from './SyncProgress'
import { call, errorText, errorMessage, state, t } from './state'

type Progress = {
  drafting: boolean
  step: ReplyStep
  preview?: PreviewProgress
  stopping?: boolean
  sent?: boolean
  failure?: { code: Code; message: string }
}

function submitted(step: ReplyStep) {
  return step === 'send' || step === 'verify' || step === 'save'
}

export function useReplyProgress(
  target: ReplyTarget,
  engine: string,
  close: () => void,
  refresh: () => void,
  restore: (draft?: string) => void
) {
  const workspace = state((s) => s.data!.active)
  const [progress, update] = useState<Progress>()
  const active = useRef<{ jobId: string; off: () => void; step: ReplyStep } | undefined>(undefined)
  useEffect(
    () => () => {
      const current = active.current
      if (!current) return
      current.off()
      if (!submitted(current.step)) window.social.cancel(current.jobId)
      active.current = undefined
    },
    []
  )
  function back(draft?: string) {
    update(undefined)
    restore(draft)
  }
  function dismiss() {
    if (
      !progress ||
      progress.sent ||
      progress.failure?.code === 'reply-unconfirmed' ||
      progress.failure?.code === 'reply-save-failed'
    )
      return close()
    if (progress.failure) return back()
    const current = active.current
    if (!current || submitted(current.step) || progress.stopping) return
    update((p) => p && { ...p, stopping: true })
    window.social.cancel(current.jobId)
  }
  async function start(text?: string, verifyOnly = false) {
    if (active.current || progress) return
    const drafting = text === undefined
    const { account } = target
    const instance = account.instance!
    const requestId = crypto.randomUUID()
    const jobId = replyJobId(requestId)
    const request = {
      brand: workspace,
      id: target.watchId,
      commentKey: target.commentKey,
      engine,
      requestId,
      target: {
        id: account.id,
        instance,
        workId: account.workId ?? null,
        postUrl: target.url,
        author: target.author,
        body: target.body
      }
    }
    update({ drafting, step: 'queued' })
    const off = observeSync(
      {
        workspace,
        id: account.id,
        instance: drafting ? replyDraftLane(engine) : instance,
        requestId,
        jobId
      },
      replySteps,
      (change) => {
        if (active.current?.jobId !== jobId) return
        if ('step' in change) active.current.step = change.step
        update((p) => p && { ...p, ...change })
      }
    )
    active.current = { jobId, off, step: 'queued' }
    try {
      if (drafting) {
        const draft = await call('comment.generateReply', request)
        if (active.current?.jobId === jobId) back(draft)
      } else {
        await call('comment.reply', { ...request, text: text.trim(), permitted: true, verifyOnly })
        if (active.current?.jobId !== jobId) return
        update({ drafting, step: 'save', sent: true })
        refresh()
      }
    } catch (error) {
      if (active.current?.jobId !== jobId) return
      const step = active.current.step
      const { code } = errorText(error)
      if (code === 'canceled' && !submitted(step)) return back()
      // A lost response after submission cannot safely return to the editor.
      const outcome =
        step === 'save'
          ? 'reply-save-failed'
          : submitted(step) && code !== 'reply-unavailable'
            ? 'reply-unconfirmed'
            : code
      const failure = { code: outcome, message: errorMessage(outcome) }
      update((p) => p && { ...p, preview: undefined, failure })
    } finally {
      off()
      if (active.current?.jobId === jobId) active.current = undefined
    }
  }
  const dismissDisabled =
    !!progress &&
    !progress.failure &&
    !progress.sent &&
    (submitted(progress.step) || !!progress.stopping)
  return { progress, start, dismiss, dismissDisabled }
}

export function ReplyProgress({
  target,
  engine,
  text,
  progress,
  dismiss
}: {
  target: ReplyTarget
  engine: string
  text: string
  progress: Progress
  dismiss: () => void
}) {
  const locale = state((s) => s.data!.locale)
  const { step, drafting, preview, failure, sent, stopping } = progress
  const running = !failure && !sent
  const uncertain = failure?.code === 'reply-unconfirmed'
  const saveFailed = failure?.code === 'reply-save-failed'
  const complete = sent || uncertain || saveFailed
  const steps = drafting ? draftSteps : deliverySteps
  const status = useRef<HTMLDivElement>(null)
  useEffect(() => {
    status.current?.focus()
  }, [running])
  return (
    <div
      className="openingPanel syncPanel replyProgress"
      tabIndex={-1}
      ref={running ? status : undefined}
    >
      <div className="row">
        <div className="push">
          <AccountName account={target.account} />
        </div>
        <Identity id={engine} />
      </div>
      <div className="replyContext">
        <AccountName account={{ ...target.account, label: target.author }} />
        <p dir="auto">{target.body}</p>
        {!drafting && (
          <p dir="auto">
            <b>{t('Your reply', '回复内容')}</b> · {text.trim()}
          </p>
        )}
      </div>
      {running && preview && step !== 'save' && (
        <AccountPreview
          frame={preview.stage === 'frame' ? preview : undefined}
          live={preview.stage !== 'preview-unavailable'}
          unavailable={preview.stage === 'preview-unavailable'}
        />
      )}
      <SyncTimeline
        heading={drafting ? t('Draft progress', '草稿生成进度') : t('Reply progress', '回复进度')}
        steps={steps}
        labels={replySteps}
        step={step}
        running={running}
        failure={failure?.message}
      />
      {!running && (
        <div
          ref={status}
          tabIndex={-1}
          role={failure ? 'alert' : 'status'}
          className={
            'openingResult ' + (uncertain || saveFailed ? 'attention' : failure ? 'failed' : 'success')
          }
        >
          {failure ? (
            <>
              <div className="row">
                <AlertCircle />
                <b>
                  {uncertain
                    ? t('Delivery unconfirmed', '发送结果待确认')
                    : saveFailed
                      ? t('Reply sent · Read status unavailable', '回复已发送 · 未能更新已读状态')
                      : drafting
                        ? t('Draft failed', '草稿生成失败')
                        : t('Reply failed', '回复失败')}{' '}
                  {!saveFailed && ' · ' + replySteps[step][locale]}
                </b>
              </div>
              {failure.message}
            </>
          ) : (
            <div className="row">
              <CheckCircle2 />
              <b>{t('Reply sent and verified', '回复已发送并核验')}</b>
            </div>
          )}
        </div>
      )}
      <div className="row openingActions">
        <small className="push" role="status">
          {running &&
            (stopping
              ? t('Stopping…', '正在停止…')
              : `${steps.indexOf(step) + 1} / ${steps.length} · ${replySteps[step][locale]}…`)}
        </small>
        {(!running || !submitted(step)) && (
          <button className={running ? '' : 'primary'} disabled={running && stopping} onClick={dismiss}>
            {complete
              ? t('Done', '完成')
              : failure
                ? t('Back to editor', '返回编辑')
                : drafting
                  ? t('Stop drafting', '停止生成')
                  : t('Stop reply', '停止回复')}
          </button>
        )}
      </div>
    </div>
  )
}
