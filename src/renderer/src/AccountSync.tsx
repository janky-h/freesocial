import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Circle, LoaderCircle, RefreshCw } from 'lucide-react'
import { syncJobId, syncSteps, type SyncStep } from '../../shared/accountCenter'
import type { Output } from '../../shared/api'
import type { Account, PreviewProgress } from '../../shared/types'
import { AccountPreview } from './AccountPreview'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { sessionLabel } from './sessionLabel'
import { brand, call, errorText, state, t } from './state'

type Sample = Output<'account.profileRefresh'>
type Result = Output<'account.sync'>
type Progress = {
  step: SyncStep
  preview?: PreviewProgress
  result?: Result
  failure?: string
  reviewing?: boolean
  reviewError?: string
  saved?: boolean
}

function failureMessage(error: unknown) {
  const { code, message } = errorText(error)
  if (code === 'connection' || code === 'timeout')
    return t(
      'Check that DSphere Browser is running and connected, then try again.',
      '请确认 DSphere 浏览器已启动并连接，然后重试。'
    )
  if (code === 'stale')
    return t(
      'The account settings changed. Reopen Account Center and try again.',
      '账号设置已更改，请重新打开账号中心后重试。'
    )
  if (code === 'denied' || code === 'unsupported' || code === 'needs-auth')
    return t(
      'Open the account in DSphere, check sign-in and confirm you can see the profile. Then try again.',
      '请在 DSphere 中打开账号，检查登录状态并确认主页资料可见，然后重试。'
    )
  return message
}

export function useAccountSync(
  account: Account,
  profile: boolean,
  onSaved: (sample: Sample | null) => void,
  renderProfile: (sample: Sample) => ReactNode
) {
  const locale = state((s) => s.data!.locale)
  const [progress, setProgress] = useState<Progress | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const { id, instance, workId } = account
  const workspace = brand()
  function start() {
    if (stop.current || !instance) return
    const requestId = crypto.randomUUID()
    const jobId = syncJobId(requestId)
    let closed = false
    let finished = false
    setProgress({ step: 'queued' })
    const off = window.social.on((event) => {
      if (closed || finished) return
      if (event.type === 'account-sync-preview') {
        if (
          event.brand === workspace &&
          event.account === id &&
          event.requestId === requestId &&
          event.jobId === jobId
        )
          setProgress((p) => p && { ...p, preview: event.progress })
        return
      }
      if (event.type !== 'jobs') return
      const job = event.jobs.find(
        (j) => j.id === jobId && j.account === id && j.brand === workspace && j.instance === instance
      )
      const step = job?.steps?.at(-1)?.key
      if (step && Object.hasOwn(syncSteps, step))
        setProgress((p) => p && { ...p, step: step as SyncStep })
    })
    stop.current = () => {
      closed = true
      if (!finished) {
        off()
        window.social.cancel(jobId)
      }
    }
    void call('account.sync', {
      brand: workspace,
      id,
      instance,
      workId: workId ?? null,
      requestId,
      profile
    })
      .then((result) => {
        if (closed || workspace !== brand()) {
          if (result.sample)
            void call('account.profileReview', {
              brand: workspace,
              id,
              sample: result.sample.sample,
              accept: false
            }).catch(() => {})
          return
        }
        setProgress((p) => p && { ...p, step: result.sample ? 'stage' : 'session', result })
      })
      .catch((error) => {
        if (!closed)
          setProgress((p) => p && { ...p, preview: undefined, failure: failureMessage(error) })
      })
      .finally(() => {
        finished = true
        if (!closed) off()
      })
  }
  function close() {
    stop.current?.()
    stop.current = null
    setProgress(null)
  }
  if (!progress) return { start, panel: null }
  const { step, preview, result, failure, reviewing, reviewError, saved } = progress
  const pending = saved ? null : result?.sample
  async function review(accept: boolean) {
    if (reviewing || !pending) return
    setProgress((p) => p && { ...p, reviewing: true, reviewError: undefined })
    try {
      const sample = await call('account.profileReview', {
        brand: workspace,
        id,
        sample: pending.sample,
        accept
      })
      onSaved(sample)
      if (accept) setProgress((p) => p && { ...p, reviewing: false, saved: true })
      else close()
    } catch (error) {
      setProgress((p) => p && { ...p, reviewing: false, reviewError: errorText(error).message })
    }
  }
  function dismiss() {
    if (pending) void review(false)
    else close()
  }
  const running = !result && !failure
  const steps: SyncStep[] = ['queued']
  if (profile) {
    if (workId) steps.push('access')
    steps.push('open', 'read', 'validate')
  }
  steps.push('session')
  if (profile) steps.push('stage')
  const current = steps.indexOf(step)
  const attention = result && result.session !== 'signed-in'
  const differentAccount = result?.session === 'mismatch'
  const timeline = (
    <div className="openingTimeline">
      <h3>{t('Sync progress', '同步进度')}</h3>
      {steps.map((key, index) => (
        <div className="row" key={key} aria-current={index === current && running ? 'step' : undefined}>
          {index > current ? (
            <Circle className="syncWaiting" />
          ) : index === current && failure ? (
            <AlertCircle className="openFailed" />
          ) : index === current && running ? (
            <LoaderCircle className="spin" />
          ) : key === 'session' && attention ? (
            <AlertCircle className="syncWarning" />
          ) : (
            <CheckCircle2 className="openSuccess" />
          )}
          <span className="push">{syncSteps[key][locale]}</span>
          {key === 'session' && result && <small>{sessionLabel(result.session)}</small>}
        </div>
      ))}
    </div>
  )
  const panel = (
    <Drawer title={t('Sync account', '同步账号')} close={dismiss}>
      <div className="openingPanel syncPanel">
        <div className="row">
          <div className="push">
            <AccountName account={account} />
          </div>
          <small className="row">
            <DS />
            {workId ? t('Work Portal', '工作门户') : t('Default session', '默认会话')}
          </small>
        </div>
        {profile && (
          <AccountPreview
            frame={preview?.stage === 'frame' ? preview : undefined}
            live={running && step !== 'stage' && !!preview && preview.stage !== 'preview-unavailable'}
            unavailable={!running || preview?.stage === 'preview-unavailable'}
          />
        )}
        {result?.sample ? (
          <details className="syncSummary">
            <summary>
              {t('Sync progress', '同步进度')} · {sessionLabel(result.session)}
            </summary>
            {timeline}
          </details>
        ) : (
          timeline
        )}
        {failure && (
          <div role="alert" className="openingResult failed">
            <div className="row">
              <AlertCircle /> <b>{t('Sync failed', '同步失败')}</b>
            </div>
            {failure}
          </div>
        )}
        {result && (
          <div
            role="status"
            className={'openingResult ' + (attention && !saved ? 'attention' : 'success')}
          >
            <div className="row">
              {attention && !saved ? <AlertCircle /> : <CheckCircle2 />}
              <b>
                {saved
                  ? t('Profile saved locally', '账号资料已保存到本地')
                  : pending
                    ? t('Review profile', '核对账号资料')
                    : sessionLabel(result.session)}
              </b>
            </div>
            {differentAccount && pending
              ? t(
                  'DSphere reports a different account. Check the profile carefully and discard these figures if they belong to someone else.',
                  'DSphere 提示当前登录的是其他账号。请仔细核对主页，如资料不属于所选账号，请放弃。'
                )
              : pending
                ? t(
                    'Confirm that this profile belongs to the selected account before saving.',
                    '请核对主页是否属于所选账号，确认后再保存。'
                  )
                : !saved &&
                  (attention
                    ? t(
                        'Open the account in DSphere and check the active sign-in.',
                        '请在 DSphere 中打开账号并核对登录身份。'
                      )
                    : t(
                        'Session status synced. This address only supports session checks.',
                        '会话状态已同步，此网址仅支持核验登录状态。'
                      ))}
          </div>
        )}
        {result?.sample && renderProfile(result.sample)}
        {pending && (
          <small>
            {t(
              'Saving these figures does not change the browser binding or publishing permissions.',
              '保存这些数据不会更改浏览器绑定或发布权限。'
            )}
          </small>
        )}
        {reviewError && (
          <div role="alert" className="openingResult failed">
            {reviewError}
          </div>
        )}
        <div className="row openingActions">
          <small className="push" role="status">
            {running ? syncSteps[step][locale] + '…' : reviewing ? t('Updating…', '正在更新…') : ''}
          </small>
          <button disabled={reviewing} onClick={dismiss}>
            {running ? t('Stop sync', '停止同步') : pending ? t('Discard', '放弃') : t('Done', '完成')}
          </button>
          {pending && (
            <button disabled={reviewing} className="primary" onClick={() => void review(true)}>
              {t('Save profile', '保存资料')}
            </button>
          )}
          {failure && (
            <button
              className="primary"
              onClick={() => {
                close()
                start()
              }}
            >
              <RefreshCw />
              {t('Try again', '重试')}
            </button>
          )}
        </div>
      </div>
    </Drawer>
  )
  return { start, panel }
}
