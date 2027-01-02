import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, ImageOff, LoaderCircle, Monitor, Clock3 } from 'lucide-react'
import type { Account, OpenProgress, SessionStatus } from '../../shared/types'
import type { Output } from '../../shared/api'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { brand, call, errorText, refresh, state, t } from './state'

type Outcome = Output<'account.open'>
type Step = Exclude<OpenProgress['stage'], 'frame' | 'preview-unavailable' | 'verified'>
type Opening = {
  account: Account
  steps: Step[]
  frame?: Extract<OpenProgress, { stage: 'frame' }>
  unavailable?: boolean
  result?: Outcome
  session?: SessionStatus
  error?: string
  done?: boolean
}

function resultMessage(result: Outcome, session?: SessionStatus) {
  if (result === 'local' || result === 'managed') {
    if (session === 'signed-in') return t('The selected account is signed in.', '所选账号已登录。')
    if (session === 'mismatch')
      return t(
        'A different account is signed in. Check the profile in DSphere before continuing.',
        '当前登录的是其他账号。请先在 DSphere 中核对身份。'
      )
    if (session === 'signed-out')
      return t(
        'The tab opened. Sign in to the selected account in DSphere.',
        '标签页已打开。请在 DSphere 中登录所选账号。'
      )
    if (session === 'offline' || session === 'unchecked')
      return t(
        'The tab opened, but sign-in could not be verified. Check the account in DSphere.',
        '标签页已打开，暂时无法核验登录状态。请在 DSphere 中检查账号。'
      )
  }
  const messages: Record<Outcome, string> = {
    managed: t(
      'Account tab opened in DSphere Browser. Check sign-in there.',
      '已在 DSphere 浏览器中打开账号页面，请在浏览器中确认登录状态。'
    ),
    local: t(
      'Platform opened in the default DSphere session. Check the active account.',
      '已在 DSphere 默认会话中打开平台，请确认当前登录的账号。'
    ),
    offline: t(
      'The bound DSphere Browser is offline. Connect that instance or update the binding.',
      '绑定的 DSphere 浏览器离线，请连接该实例或更新绑定。'
    ),
    limit: t(
      'Your DSphere plan has reached its open account limit.',
      '已达到 DSphere 套餐允许同时打开的账号数量上限。'
    ),
    review: t(
      'Review the account request in DSphere Browser.',
      '请在 DSphere 浏览器中确认账号打开请求。'
    ),
    'signing-in': t(
      'Account tab opened. Sign-in is in progress in DSphere Browser.',
      '账号页面已打开，DSphere 浏览器正在登录。'
    ),
    'account-details': t(
      'Complete the extra sign-in fields in DSphere’s side panel under Account Details.',
      '请在 DSphere 侧边栏的“账号详情”中补充登录所需的字段。'
    ),
    'sign-in': t(
      'Account tab opened. Complete sign-in in DSphere Browser.',
      '账号页面已打开，请在 DSphere 浏览器中完成登录。'
    ),
    unconfirmed: t(
      'Could not confirm the tab opened. Check DSphere Browser before trying again.',
      '无法确认页面是否已打开，请先检查 DSphere 浏览器再重试。'
    )
  }

  return messages[result]
}

function failure(e: unknown) {
  switch (e instanceof Error && e.message) {
    case 'denied':
      return t(
        'Check the Work Portal link and permission to open this account.',
        '请检查工作门户关联和此账号的打开权限。'
      )
    case 'stale':
      return t(
        'The binding changed. Reopen the account from the updated list.',
        '绑定已变更，请从更新后的列表重新打开账号。'
      )
    case 'connection':
    case 'timeout':
      return t(
        'The connection was interrupted. Check DSphere for an open tab before trying again.',
        '连接中断。请先检查 DSphere 中是否已打开标签页，再决定是否重试。'
      )
    default:
      return errorText(e).message
  }
}

function stageLabel(step: Step) {
  return {
    queued: t('Wait for the bound browser', '等待绑定的浏览器'),
    detect: t('Check DSphere Browser', '检测 DSphere 浏览器'),
    launch: t('Start DSphere Browser', '启动 DSphere 浏览器'),
    access: t('Check Work Portal access', '核对工作门户权限'),
    open: t('Open account tab', '打开账号标签页'),
    confirm: t('Confirm the browser response', '确认浏览器响应'),
    preview: t('Read browser preview', '读取浏览器预览'),
    verify: t('Check sign-in status', '核验登录状态')
  }[step]
}

function OpenPanel({
  value,
  close,
  sessionLabel
}: {
  value: Opening
  close: () => void
  sessionLabel: (s: SessionStatus) => string
}) {
  const { account, steps, frame, unavailable, done, result, session, error } = value
  const locale = state((s) => s.data!.locale)
  const current = steps.at(-1)!
  const failed = !!error || result === 'offline' || result === 'limit' || result === 'unconfirmed'
  const opened = result === 'managed' || result === 'local'
  const attention =
    !!result &&
    !failed &&
    (!opened || session === 'mismatch' || session === 'signed-out' || session === 'offline')
  const live = !done && steps.includes('preview') && !unavailable
  return (
    <Drawer title={t('Open account', '打开账号')} close={close}>
      <div className="openingPanel">
        <div className="row">
          <div className="push">
            <AccountName account={account} />
          </div>
          <small className="row">
            <DS />
            {account.workId ? t('Work Portal', '工作门户') : t('Default session', '默认会话')}
          </small>
        </div>
        <div className="openingPreview">
          <div className="row">
            <Monitor aria-hidden />
            <span className="push">{t('DSphere Browser', 'DSphere 浏览器')}</span>
            {live && frame && (
              <span className="pill ok">
                <span className="dot online" />
                {t('Live', '实时')}
              </span>
            )}
            {frame && <small>{new Date(frame.at).toLocaleTimeString(locale)}</small>}
          </div>
          <div className="openingScreen">
            {frame ? (
              <img
                draggable={false}
                src={'data:image/jpeg;base64,' + frame.jpeg}
                alt={t('Selected DSphere tab', '所选 DSphere 标签页')}
              />
            ) : done || unavailable || current === 'verify' ? (
              <>
                <ImageOff />
                <small>{t('No preview available for this tab.', '此标签页暂无预览。')}</small>
              </>
            ) : (
              <>
                <LoaderCircle className="spin" />
                <small>
                  {live
                    ? t('Waiting for a verified screenshot…', '正在等待已核验的画面…')
                    : t('Preview begins when the tab opens.', '标签页打开后将显示预览。')}
                </small>
              </>
            )}
          </div>
        </div>
        {done && (
          <div
            className={'openingResult ' + (failed ? 'failed' : attention ? 'attention' : 'success')}
            role={failed ? 'alert' : 'status'}
          >
            <div className="row">
              {failed || attention ? <AlertCircle /> : <CheckCircle2 />}
              <b>
                {failed
                  ? result === 'unconfirmed'
                    ? t('Open unconfirmed', '未能确认打开结果')
                    : t('Could not complete opening', '打开未完成')
                  : attention
                    ? t('Attention needed', '需要处理')
                    : t('Tab opened', '标签页已打开')}
              </b>
            </div>
            {error || (result && resultMessage(result, session))}
          </div>
        )}
        <div className="openingTimeline">
          <h3>{t('Progress', '打开进度')}</h3>
          {steps.map((step, i) => {
            const last = i === steps.length - 1
            const stopped =
              (last && failed) ||
              (step === 'verify' &&
                !!session &&
                ['offline', 'mismatch', 'signed-out', 'unchecked'].includes(session))
            const skipped = step === 'preview' && unavailable
            return (
              <div className="row" key={step}>
                {stopped ? (
                  <AlertCircle className="openFailed" />
                ) : skipped ? (
                  <ImageOff />
                ) : last && !done ? (
                  <LoaderCircle className="spin" />
                ) : (
                  <CheckCircle2 className="openSuccess" />
                )}
                <span className="push">{stageLabel(step)}</span>
                {skipped && <small>{t('Unavailable', '不可用')}</small>}
                {step === 'verify' && session && <small>{sessionLabel(session)}</small>}
              </div>
            )
          })}
        </div>
        <div className="row openingActions">
          <small className="push" aria-live="polite">
            {!done ? (
              <>
                <Clock3 />
                {stageLabel(current)}…
              </>
            ) : frame ? (
              t('Last frame · Cleared when closed', '最后画面 · 关闭面板后清除')
            ) : null}
          </small>
          <button className={done ? 'primary' : ''} onClick={close}>
            {done ? t('Done', '完成') : t('Stop and close', '停止并关闭')}
          </button>
        </div>
      </div>
    </Drawer>
  )
}

// Only a user click dispatches an open. Remounting or redrawing the sheet cannot repeat it.
export function useAccountOpening(sessionLabel: (status: SessionStatus) => string) {
  const [value, setValue] = useState<Opening | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  function close() {
    stop.current?.()
    stop.current = null
    setValue(null)
  }
  function start(account: Account, center: boolean) {
    if (stop.current || !account.instance) return
    const { id, instance, workId } = account
    const workspace = brand(),
      requestId = crypto.randomUUID()
    let jobId = '',
      closed = false
    let current: Opening = { account, steps: ['queued'] }
    setValue(current)
    function update(patch: Partial<Opening>) {
      if (closed || brand() !== workspace) return
      current = { ...current, ...patch }
      setValue(current)
    }
    function advance(step: Step) {
      if (!current.steps.includes(step)) update({ steps: [...current.steps, step] })
    }
    const off = window.social.on((event) => {
      if (
        event.type !== 'account-open' ||
        event.requestId !== requestId ||
        event.account !== id ||
        event.brand !== workspace
      )
        return
      if (jobId && jobId !== event.jobId) return
      jobId = event.jobId
      if (closed) {
        window.social.cancel(jobId)
        off()
        return
      }
      const { progress } = event
      if (progress.stage === 'frame') update({ frame: progress, unavailable: false })
      else if (progress.stage === 'verified') update({ session: progress.status })
      else if (progress.stage === 'preview-unavailable') update({ unavailable: true, frame: undefined })
      else {
        if (progress.stage === 'preview') update({ frame: undefined, unavailable: false })
        advance(progress.stage)
      }
    })
    stop.current = () => {
      closed = true
      if (jobId && !current.done) window.social.cancel(jobId)
      if (jobId || current.done) off()
    }
    void (async () => {
      try {
        const result = await call('account.open', {
          brand: workspace,
          id,
          instance,
          workId: workId ?? null,
          center,
          requestId
        })
        if (closed || brand() !== workspace) return
        update({ result })
        if (!current.session && !['offline', 'limit', 'unconfirmed', 'review'].includes(result)) {
          advance('verify')
          const session = await call('account.verifySession', { brand: workspace, id })
            .then((r) => r.status)
            .catch(() => 'unchecked' as const)
          update({ session })
          if (brand() === workspace) await refresh().catch(() => {})
        }
      } catch (e) {
        update({ error: failure(e) })
      } finally {
        off()
        update({ done: true })
      }
    })()
  }
  return {
    start,
    panel: value ? <OpenPanel value={value} close={close} sessionLabel={sessionLabel} /> : null
  }
}
